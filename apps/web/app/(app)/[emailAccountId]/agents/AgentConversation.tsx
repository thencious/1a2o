"use client";

import { ScrollPreload } from "@inboxzero/mail-ui/ScrollPreload";
import {
  memo,
  startTransition,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  type RefObject,
} from "react";
import { useEventCallback } from "usehooks-ts";
import { useWorkspaceSession } from "@/components/WorkspaceSessions";
import { useTranscriptScroll } from "./useTranscriptScroll";
import {
  CodexTurnOutput,
  type CodexItem as Item,
  type LiveAction,
} from "./CodexOutput";
import {
  HistoryContext,
  mergeSavedItems,
  reconnectHistory,
  type ConversationHistory,
  type PlanStep,
  type Turn,
  savedItems,
  useNearTranscript,
  type HistoryRpc,
} from "./conversation-history";
import { CodexArtifactContext } from "./artifact-files";
import { CodexElicitation, type Elicitation } from "./CodexElicitation";
import { turnActivity, type AgentActivity } from "./agent-activity";
import { CodexComposer } from "./CodexComposer";
import { Button } from "@/components/ui/button";
import { agentSocketUrl, command, type AgentConnection } from "./agent-command";
import { panelKey } from "./reading-position";

type Question = {
  id: string;
  question: string;
  options?: { label: string; description: string }[] | null;
};
type ServerEvent = {
  id?: string | number;
  method: string;
  params: Elicitation & {
    threadId?: string;
    threadName?: string | null;
    permissions?: Record<string, unknown>;
    turn?: Turn;
    turnId?: string;
    item?: Item;
    itemId?: string;
    delta?: string;
    processId?: string;
    stdin?: string;
    plan?: PlanStep[];
    message?: string;
    changes?: Item["changes"];
    summaryIndex?: number;
    requestId?: string | number;
    reason?: string;
    availableDecisions?: unknown[] | null;
    command?: string;
    cwd?: string;
    networkApprovalContext?: { host: string; protocol: string };
    questions?: Question[];
    error?: { message?: string };
    willRetry?: boolean;
    status?: { type: string };
  };
};

import type { ModelChoice } from "./agent-schedules";
import type { ThreadComposer } from "./thread-composer";

export const AgentConversation = memo(function AgentConversation({
  id,
  threadId,
  active,
  composer,
  onModel,
  reveal,
  finishReveal,
  inputRef,
  nativeActivity,
  onRename,
  renameRef,
  dropVersion,
  takeDroppedFiles,
  onStatus,
  onWorking,
  generation,
}: {
  id: string;
  threadId: string;
  active: boolean;
  composer: ThreadComposer;
  onModel?: (selection: ModelChoice) => void;
  reveal?: { path: string };
  finishReveal?: (error?: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  nativeActivity?: AgentActivity;
  onRename: (id: string, title: string) => void;
  renameRef: RefObject<((name: string) => Promise<void>) | null>;
  dropVersion?: number;
  takeDroppedFiles?: () => File[];
  onStatus: (connection: AgentConnection) => void;
  onWorking?: (working: boolean) => void;
  generation: number;
}) {
  const socket = useRef<WebSocket | null>(null);
  const waiters = useRef(
    new Map<
      string,
      { resolve: (value: unknown) => void; reject: (error: Error) => void }
    >(),
  );
  const [settings, setSettings] = useState({ model: "", effort: "", cwd: "" });
  const [voiceEvents] = useState(() => new EventTarget());
  const [usage, setUsage] = useState("");
  const [prediction, setPrediction] = useState({ turnId: "", text: "" });
  const transcript = useRef<HTMLDivElement>(null);
  const [{ turns, cursor }, setHistory] = useState<ConversationHistory>({
    turns: [],
  });
  // History is read on demand by ArrowUp and /speak. A streaming token
  // shouldn't cause the prompt and all its controls to re-render.
  const getTurns = useEventCallback(() => turns);
  const transcriptBody = useTranscriptScroll(
    transcript,
    active,
    panelKey(id, threadId),
    turns,
    cursor,
  );
  const setTurns = useCallback((update: (turns: Turn[]) => Turn[]) => {
    setHistory((history) => {
      const turns = update(history.turns);
      return turns === history.turns ? history : { ...history, turns };
    });
  }, []);
  const [prompts, setPrompts] = useState<ServerEvent[]>([]);

  const previousCursors = useRef(new Set<string>());
  const [connected, setConnected] = useState(false);
  const [remoteActive, setRemoteActive] = useState(false);
  const [responseRetry, setResponseRetry] = useState<{
    turnId: string;
    message: string;
  }>();
  const [failure, setFailure] = useState("");

  // Workspace sessions stay connected when React hides a tab. Keep accepting
  // text, but don't render each fragment in an invisible transcript.
  const visible = useRef(false);
  const resumeStream = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!active) return;
    const update = () => {
      visible.current = !document.hidden;
      if (visible.current) resumeStream.current?.();
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      visible.current = false;
      document.removeEventListener("visibilitychange", update);
    };
  }, [active]);

  useWorkspaceSession(transcript, `${id}:${threadId}:${generation}`, () => {
    let disposed = false;
    let connection: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    function clearTurnRetry(turnId: string) {
      setResponseRetry((retry) =>
        retry?.turnId === turnId ? undefined : retry,
      );
    }
    function applyItem(event: ServerEvent) {
      // Keep keyboard input in every panel ahead of transcript work.
      startTransition(() => {
        if (
          event.params.turnId &&
          (event.method.startsWith("item/") ||
            event.method === "turn/plan/updated")
        )
          clearTurnRetry(event.params.turnId);
        setTurns((old) => updateItem(old, event));
      });
    }
    // Adjacent chunks for the same output can arrive several times per frame.
    // Keep typing ahead of that work, but never buffer past another event.
    let pending: ServerEvent | undefined;
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    function flushDelta() {
      const event = pending;
      if (!event) return;
      pending = undefined;
      resumeStream.current = null;
      clearTimeout(flushTimer);
      applyItem(event);
    }
    function bufferDelta(event: ServerEvent) {
      const { method, params } = event;
      if (
        event.id !== undefined ||
        !params.itemId ||
        !params.turnId ||
        typeof params.delta !== "string" ||
        !method.startsWith("item/")
      )
        return false;
      if (
        pending?.method === method &&
        pending.params.turnId === params.turnId &&
        pending.params.itemId === params.itemId &&
        pending.params.summaryIndex === params.summaryIndex
      ) {
        pending.params.delta = (pending.params.delta ?? "") + params.delta;
      } else {
        flushDelta();
        pending = event;
        resumeStream.current = flushDelta;
        if (visible.current)
          flushTimer = setTimeout(() => {
            if (visible.current) flushDelta();
          }, 32);
      }
      return true;
    }
    function retry(detail: string) {
      if (attempts < 3) {
        onStatus({ status: "Reconnecting", detail });
        timer = setTimeout(connect, 750 * 2 ** attempts++);
      } else onStatus({ status: "Disconnected", detail });
    }
    async function connect() {
      try {
        const { url } = await command<{ url: string }>({
          op: "connect",
          id,
          view: "app",
          threadId,
        });
        if (disposed) return;
        const ws = new WebSocket(agentSocketUrl(url));
        socket.current = connection = ws;
        let connectionError = "";
        ws.onmessage = ({ data }) => {
          if (disposed) return;
          const message = JSON.parse(data);
          if (message.type === "event" && bufferDelta(message.event)) return;
          flushDelta();
          if (message.type === "ready") {
            if (message.threadId && message.threadId !== threadId) {
              connectionError =
                "The active conversation changed. Reconnecting.";
              ws.close();
              return;
            }
            if (message.threadName) onRename(threadId, message.threadName);
            attempts = 0;
            setSettings({
              model: message.model || "",
              effort: message.effort || "",
              cwd: message.cwd || "",
            });
            previousCursors.current.clear();
            setHistory((previous) =>
              reconnectHistory(previous, {
                turns: message.turns,
                cursor: message.cursor ?? undefined,
              }),
            );
            setRemoteActive(message.status?.type === "active");
            setResponseRetry(undefined);
            setPrompts([]);
            setConnected(true);
            onStatus({ status: "Connected" });
          } else if (message.type === "error") {
            connectionError ||= message.error;
            onStatus({ status: "Reconnecting", detail: connectionError });
          } else if (message.type === "result") {
            if (message.token) {
              const waiter = waiters.current.get(message.token);
              waiters.current.delete(message.token);
              if (message.error) waiter?.reject(new Error(message.error));
              else waiter?.resolve(message.result);
            }
            // History and file errors stay with their item, outside the composer.
            if (
              message.action === "older" ||
              message.action === "turnItems" ||
              message.action === "savedOutput" ||
              message.action === "savedImage" ||
              message.action === "rename" ||
              message.action === "artifact" ||
              message.action === "openArtifactFolder"
            )
              return;
            if (message.error) setFailure(message.error);
            else if (message.action === "send" || message.action === "steer") {
              if (message.result?.turn)
                setTurns((old) => mergeTurn(old, message.result.turn));
            }
          } else if (message.type === "event") {
            const event: ServerEvent = message.event;
            const { params } = event;
            if (
              event.method === "thread/name/updated" &&
              params.threadId === threadId &&
              params.threadName
            ) {
              onRename(threadId, params.threadName);
            } else if (event.method.startsWith("thread/realtime/")) {
              voiceEvents.dispatchEvent(
                new CustomEvent("voice", { detail: event }),
              );
            } else if (event.method === "thread/prediction/updated") {
              const { result, sourceTurnId } = message.event.params;
              setPrediction({ turnId: sourceTurnId, text: result?.text || "" });
            } else if (event.method === "thread/tokenUsage/updated") {
              const usage = message.event.params.tokenUsage;
              if (usage?.last)
                setUsage(
                  `${[
                    usage.last.totalTokens?.toLocaleString(),
                    usage.modelContextWindow?.toLocaleString(),
                  ]
                    .filter(Boolean)
                    .join(" / ")} tokens`,
                );
            } else if (event.id !== undefined) {
              setPrompts((old) => [
                ...old.filter(({ id }) => id !== event.id),
                event,
              ]);
            } else if (event.method === "serverRequest/resolved") {
              setPrompts((old) =>
                old.filter(({ id }) => id !== params.requestId),
              );
            } else if (event.method === "thread/status/changed") {
              setRemoteActive(params.status?.type === "active");
              if (params.status?.type === "idle") setResponseRetry(undefined);
            } else if (event.method === "error" && params.error?.message) {
              // Codex retries a response on the same live Chat connection.
              // Never let that temporary status overwrite a real send failure.
              if (params.willRetry && params.turnId) {
                setResponseRetry({
                  turnId: params.turnId,
                  message: params.error.message,
                });
              } else {
                setResponseRetry(undefined);
                setFailure(params.error.message);
              }
            } else if (
              params.turn &&
              (event.method === "turn/started" ||
                event.method === "turn/completed")
            ) {
              setTurns((old) => mergeTurn(old, params.turn!));
              if (event.method === "turn/completed") {
                clearTurnRetry(params.turn.id);
                setRemoteActive(false);
              }
            } else if (params.turnId) {
              applyItem(event);
            }
          }
        };
        ws.onclose = (event) => {
          if (disposed) return;
          flushDelta();
          socket.current = null;
          for (const waiter of waiters.current.values())
            waiter.reject(
              new Error(
                "Connection lost. Check the conversation before retrying.",
              ),
            );
          waiters.current.clear();
          setConnected(false);
          retry(
            connectionError || event.reason || "The Codex connection closed.",
          );
        };
      } catch (error) {
        if (disposed) return;
        retry(
          error instanceof Error
            ? error.message
            : "Could not connect to Codex.",
        );
      }
    }
    onStatus({ status: "Connecting" });
    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(flushTimer);
      resumeStream.current = null;
      connection?.close();
      for (const waiter of waiters.current.values())
        waiter.reject(new Error("Conversation closed."));
      waiters.current.clear();
      socket.current = null;
    };
  });

  function send(message: object) {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    socket.current.send(JSON.stringify(message));
    return true;
  }

  const actionGroup = useId();
  const last = turns.at(-1);
  const running = last?.status === "inProgress";
  const working = running || remoteActive;
  useEffect(() => {
    onWorking?.(working);
  }, [onWorking, working]);
  const rpc = useCallback(
    <T,>(type: string, payload: object = {}): Promise<T> =>
      new Promise((resolve, reject) => {
        const ws = socket.current;
        if (ws?.readyState !== WebSocket.OPEN)
          return reject(new Error("Reconnect to Codex first."));
        const token = crypto.randomUUID();
        const timer = setTimeout(() => {
          waiters.current.delete(token);
          reject(
            new Error(
              type === "send" || type === "steer"
                ? "Codex did not confirm delivery. Check this thread before retrying."
                : `Codex did not respond to ${type}.`,
            ),
          );
        }, 90_000);
        waiters.current.set(token, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value as T);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        try {
          const data = JSON.stringify({ type, token, ...payload });
          const size = 48_000;
          if (data.length <= size) ws.send(data);
          else
            for (let i = 0; i < data.length; i += size)
              ws.send(
                JSON.stringify({
                  type: "packet",
                  data: data.slice(i, i + size),
                  last: i + size >= data.length,
                }),
              );
        } catch (error) {
          clearTimeout(timer);
          waiters.current.delete(token);
          reject(error);
        }
      }),
    [],
  );
  useImperativeHandle(
    renameRef,
    () => (name: string) => rpc<void>("rename", { name }),
    [rpc],
  );
  const addHistory = useCallback(
    (turnId: string, saved: Item[]) => {
      setTurns((rows) =>
        rows.map((turn) =>
          turn.id === turnId && turn.itemsView === "summary"
            ? {
                ...turn,
                itemsView: "full",
                previousItems: undefined,
                items: mergeSavedItems(saved, turn.items),
              }
            : turn,
        ),
      );
    },
    [setTurns],
  );
  const files = useMemo<
    NonNullable<React.ContextType<typeof CodexArtifactContext>>
  >(
    () => ({
      read: (path) => rpc("artifact", { path }),
      openFolder: (path) => rpc("openArtifactFolder", { path }),
    }),
    [rpc],
  );
  // CLI clicks share this thread's authenticated file bridge without switching editors.
  const lastReveal = useRef<typeof reveal>(undefined);
  useEffect(() => {
    if (!connected || !reveal || lastReveal.current === reveal) return;
    lastReveal.current = reveal;
    files.openFolder(reveal.path).then(
      () => finishReveal?.(),
      (error: Error) => finishReveal?.(error.message),
    );
  }, [connected, reveal, files, finishReveal]);

  // One live row owns the preview, elapsed time and stop button. Keep a
  // standalone status only when there isn't an action to attach them to.
  const current = turnActivity(
    running ? last.items : [],
    running
      ? last.plan?.find((step) => step.status === "inProgress")?.step
      : undefined,
  );
  const preferredActivity =
    nativeActivity &&
    (!/^Working[… .]*$/i.test(nativeActivity.label) ||
      current.label === "Working…")
      ? nativeActivity
      : current;
  const activity: AgentActivity =
    connected && running && responseRetry?.turnId === last.id
      ? { label: `Codex · ${responseRetry.message}` }
      : preferredActivity;
  const detail =
    activity.detail ||
    (activity.label === current.label ? current.detail : undefined);
  const activityText =
    detail && detail !== activity.label
      ? `${activity.label} · ${detail}`
      : activity.label;
  const showActivity = active && (nativeActivity || (connected && working));
  const showGreeting =
    connected &&
    !last &&
    !cursor &&
    !showActivity &&
    !prompts.length &&
    !failure;
  const stopTurn =
    active && connected && running
      ? () => {
          composer.setPaused(true);
          rpc("stop", { turnId: last.id }).catch((error) =>
            setFailure(error.message),
          );
        }
      : undefined;
  const controls = showActivity && (
    <ActivityControls
      elapsed={nativeActivity?.elapsed}
      startedAt={
        current.startedAt ??
        (running && last.startedAt ? last.startedAt * 1000 : undefined)
      }
      onStop={stopTurn}
    />
  );
  const inlineAction =
    showActivity && current.itemId
      ? { itemId: current.itemId, label: activity.label, detail, controls }
      : undefined;
  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      role="group"
      aria-label="Chat editor"
      onClick={(event) => {
        const target = event.target;
        if (
          !active ||
          event.defaultPrevented ||
          !(target instanceof Element) ||
          !event.currentTarget.contains(target) ||
          target.closest(
            "button, a, label, input, textarea, select, summary, canvas, video, audio, [contenteditable], [role=button]",
          ) ||
          !window.getSelection()?.isCollapsed
        )
          return;
        inputRef.current?.focus({ preventScroll: true });
      }}
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          !stopTurn ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          !event.currentTarget.contains(event.target as Node)
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) stopTurn();
      }}
    >
      <div
        ref={transcript}
        data-workspace-scroll="managed"
        style={{ overflowAnchor: "none" }}
        className="min-h-0 min-w-0 flex-1 scroll-pt-6 overflow-y-auto px-3 pb-2 text-xs [overflow-wrap:anywhere]"
      >
        {showGreeting && (
          <p className="grid h-full select-none place-items-center px-2 text-balance text-center text-base font-medium text-foreground/80">
            What can I help you with today?
          </p>
        )}
        <ScrollPreload
          edge="top"
          next={active && connected && cursor}
          onLoad={async () => {
            if (!cursor) return;
            const page = await rpc<{ data: Turn[]; nextCursor?: string }>(
              "older",
              { cursor },
            );
            previousCursors.current.add(cursor);
            const next =
              page.nextCursor && !previousCursors.current.has(page.nextCursor)
                ? page.nextCursor
                : undefined;
            setHistory((current) => {
              if (current.cursor !== cursor) return current;
              const seen = new Set(current.turns.map(({ id }) => id));
              const older = page.data.filter(({ id }) => {
                if (seen.has(id)) return false;
                seen.add(id);
                return true;
              });
              return {
                turns: [...older.reverse(), ...current.turns],
                cursor: next,
              };
            });
          }}
        />
        <div
          ref={transcriptBody}
          data-agent-transcript
          className="flow-root min-w-0"
        >
          <CodexArtifactContext.Provider value={files}>
            <HistoryContext.Provider value={rpc}>
              {turns.map((turn) => (
                <ConversationTurn
                  key={turn.id}
                  turn={turn}
                  actionGroup={actionGroup}
                  running={turn === last && running}
                  live={turn === last ? inlineAction : undefined}
                  transcript={transcript}
                  enabled={active && connected}
                  rpc={rpc}
                  onHistory={addHistory}
                />
              ))}
            </HistoryContext.Provider>
          </CodexArtifactContext.Provider>
          {prompts.map((prompt) => (
            <PromptCard
              key={prompt.id}
              prompt={prompt}
              respond={(result) =>
                send({ type: "answer", requestId: prompt.id, ...result })
              }
            />
          ))}
          {showActivity && !inlineAction && (
            <div
              className="flex min-w-0 items-center py-1 text-muted-foreground"
              role="group"
              aria-label="Agent activity"
            >
              <span
                role="status"
                className="min-w-0 truncate"
                title={activityText}
              >
                {activityText}
              </span>
              {controls}
            </div>
          )}
        </div>
      </div>
      {failure && (
        <p
          role="alert"
          className="max-h-20 overflow-auto px-3 py-1 text-xs text-destructive"
        >
          {failure}
        </p>
      )}
      <CodexComposer
        key={threadId}
        threadId={threadId}
        composer={composer}
        onModel={onModel}
        onRename={onRename}
        inputRef={inputRef}
        dropVersion={dropVersion}
        takeDroppedFiles={takeDroppedFiles}
        active={active}
        connected={connected}
        busy={working}
        turnId={running ? last?.id : undefined}
        turnStatus={last?.status}
        settings={settings}
        usage={usage}
        voiceEvents={voiceEvents}
        prediction={prediction.turnId === last?.id ? prediction.text : ""}
        lastTurnId={last?.id}
        getTurns={getTurns}
        rpc={rpc}
        transcript={transcript}
        onError={setFailure}
      />
    </div>
  );
});

const ConversationTurn = memo(function ConversationTurn({
  turn,
  running,
  live,
  actionGroup,
  enabled,
  transcript,
  rpc,
  onHistory,
}: {
  turn: Turn;
  running: boolean;
  live?: LiveAction;
  actionGroup: string;
  enabled: boolean;
  transcript: RefObject<HTMLDivElement | null>;
  rpc: HistoryRpc;
  onHistory: (id: string, items: Item[]) => void;
}) {
  const { ref, near } = useNearTranscript<HTMLDivElement>(
    enabled && turn.itemsView === "summary",
    transcript,
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!near || failed) return;
    const controller = new AbortController();
    savedItems(rpc, turn.id, controller.signal).then(
      (items) => {
        if (!controller.signal.aborted) onHistory(turn.id, items);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => controller.abort();
  }, [near, turn.id, rpc, onHistory, failed]);
  const items = useMemo(
    () =>
      turn.previousItems && turn.itemsView === "summary"
        ? mergeSavedItems(turn.previousItems, turn.items)
        : turn.items,
    [turn.previousItems, turn.items, turn.itemsView],
  );
  return (
    <div
      ref={ref}
      data-agent-turn={turn.id}
      data-agent-summary={
        turn.itemsView === "summary" && !failed ? "" : undefined
      }
    >
      <CodexTurnOutput
        items={items}
        live={live}
        actionGroup={actionGroup}
        running={running}
      />
      {failed && near && (
        <button
          type="button"
          className="text-xs text-muted-foreground hover:underline"
          onClick={() => setFailed(false)}
        >
          Retry loading activity
        </button>
      )}
    </div>
  );
});

function ActivityControls({
  elapsed,
  startedAt,
  onStop,
}: {
  elapsed?: string;
  startedAt?: number;
  onStop?: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (elapsed || !startedAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [elapsed, startedAt]);
  const seconds = startedAt
    ? Math.max(0, Math.floor((now - startedAt) / 1000))
    : undefined;
  const time =
    elapsed ??
    (seconds === undefined
      ? undefined
      : seconds < 60
        ? `${seconds}s`
        : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`);
  return (
    <span className="ml-1 inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums">
      {time}
      {onStop && (
        <button
          type="button"
          title="Stop Codex (Esc)"
          aria-label="Stop Codex"
          aria-keyshortcuts="Escape"
          className="grid size-4 shrink-0 place-items-center rounded text-foreground hover:bg-muted hover:text-destructive"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onStop();
          }}
        >
          <span className="size-[7px] rounded-[1px] bg-current" />
        </button>
      )}
    </span>
  );
}

function PromptCard({
  prompt,
  respond,
}: {
  prompt: ServerEvent;
  respond: (result: object) => boolean;
}) {
  const { params, method } = prompt;
  const questionId = useId();
  const [answered, setAnswered] = useState(false);
  const approval =
    method === "item/commandExecution/requestApproval" ||
    method === "item/fileChange/requestApproval";
  return (
    <div className="my-2 space-y-2 rounded-md border p-2">
      {method === "mcpServer/elicitation/request" ? (
        <CodexElicitation
          params={params}
          disabled={answered}
          answer={(value) => setAnswered(respond(value))}
        />
      ) : method === "item/permissions/requestApproval" ? (
        <>
          <p>{params.reason || "Allow these permissions for this turn?"}</p>
          <pre className="max-h-32 overflow-auto whitespace-pre-wrap">
            {JSON.stringify(params.permissions, null, 2)}
          </pre>
          <div className="flex gap-3">
            <button
              type="button"
              disabled={answered}
              onClick={() => setAnswered(respond({ decision: "accept" }))}
            >
              Allow for this turn
            </button>
            <button
              type="button"
              disabled={answered}
              onClick={() => setAnswered(respond({ decision: "decline" }))}
            >
              Decline
            </button>
          </div>
        </>
      ) : approval ? (
        <>
          <p className="font-medium">
            {params.networkApprovalContext
              ? `Allow access to ${params.networkApprovalContext.host}?`
              : method.includes("fileChange")
                ? "Approve file changes?"
                : "Approve command?"}
          </p>
          {params.reason && <p>{params.reason}</p>}
          {params.command && (
            <p className="whitespace-pre-wrap break-all font-mono">
              {params.command}
            </p>
          )}
          {params.cwd && (
            <p className="break-all text-muted-foreground">{params.cwd}</p>
          )}
          <div className="flex gap-1">
            {(!params.availableDecisions ||
              params.availableDecisions.includes("accept")) && (
              <Button
                size="sm"
                className="h-6"
                disabled={answered}
                onClick={() => setAnswered(respond({ decision: "accept" }))}
              >
                Allow
              </Button>
            )}
            <Button
              size="sm"
              className="h-6"
              disabled={answered}
              variant="outline"
              onClick={() => setAnswered(respond({ decision: "decline" }))}
            >
              Decline
            </Button>
          </div>
        </>
      ) : params.questions?.length ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            setAnswered(
              respond({
                answers: Object.fromEntries(new FormData(event.currentTarget)),
              }),
            );
          }}
        >
          {params.questions.map((question) => (
            <label
              key={question.id}
              htmlFor={`${questionId}-${question.id}`}
              className="block space-y-1"
            >
              <span>{question.question}</span>
              {question.options?.length ? (
                <select
                  id={`${questionId}-${question.id}`}
                  name={question.id}
                  required
                  className="ui-field block w-full p-1"
                >
                  {question.options.map((option) => (
                    <option key={option.label} value={option.label}>
                      {option.label} · {option.description}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={`${questionId}-${question.id}`}
                  name={question.id}
                  required
                  className="ui-field block w-full p-1"
                />
              )}
            </label>
          ))}
          <Button size="sm" className="h-6" disabled={answered}>
            Answer
          </Button>
        </form>
      ) : (
        <p>Codex needs input. Open Terminal to respond.</p>
      )}
    </div>
  );
}

function mergeTurn(turns: Turn[], update: Turn) {
  const existing = turns.find((turn) => turn.id === update.id);
  if (!existing) return [...turns, update];
  const items = new Map(existing.items.map((item) => [item.id, item]));
  for (const item of update.items ?? []) items.set(item.id, item);
  // A start acknowledgement can reach the browser after completion.
  const status =
    existing.status &&
    existing.status !== "inProgress" &&
    update.status === "inProgress"
      ? existing.status
      : update.status;
  return turns.map((turn) =>
    turn.id === update.id
      ? { ...existing, ...update, status, items: [...items.values()] }
      : turn,
  );
}

function updateItem(turns: Turn[], event: ServerEvent) {
  const { method, params } = event;
  if (!params.turnId) return turns;
  const turn = turns.find(({ id }) => id === params.turnId) ?? {
    id: params.turnId,
    status: "inProgress",
    items: [],
  };
  if (method === "turn/plan/updated" && params.plan)
    return mergeTurn(turns, { ...turn, plan: params.plan, items: [] });
  if (
    (method === "item/started" || method === "item/completed") &&
    params.item
  ) {
    const existing = turn.items.find(({ id }) => id === params.item!.id);
    if (existing && method === "item/started" && existing.streaming === false)
      return turns;
    const item = {
      ...existing,
      ...params.item,
      streaming: method === "item/started",
    };
    if (existing?.aggregatedOutput && !item.aggregatedOutput)
      item.aggregatedOutput = existing.aggregatedOutput;
    return mergeTurn(turns, {
      ...turn,
      items: [item],
    });
  }
  if (!params.itemId || turn.status !== "inProgress") return turns;
  const previous = turn.items.find(({ id }) => id === params.itemId);
  if (
    previous?.streaming === false ||
    (previous?.status && previous.status !== "inProgress")
  )
    return turns;
  const [, type] = method.split("/");
  const item = { ...previous, id: params.itemId, type, streaming: true };
  switch (method) {
    case "item/agentMessage/delta":
    case "item/plan/delta":
      item.text = (item.text ?? "") + (params.delta ?? "");
      break;
    case "item/commandExecution/terminalInteraction":
      item.processId = params.processId ?? item.processId;
      item.waitingForTerminal = !params.stdin;
      break;
    case "item/fileChange/outputDelta":
    case "item/commandExecution/outputDelta":
      item.aggregatedOutput =
        (item.aggregatedOutput ?? "") + (params.delta ?? "");
      break;
    case "item/fileChange/patchUpdated":
      item.changes = params.changes;
      break;
    case "item/mcpToolCall/progress":
      item.progress = params.message;
      break;
    case "item/reasoning/summaryTextDelta": {
      const index = params.summaryIndex ?? 0;
      item.summary = [...(item.summary ?? [])];
      item.summary[index] = (item.summary[index] ?? "") + (params.delta ?? "");
      break;
    }
    default:
      return turns;
  }
  return mergeTurn(turns, { ...turn, items: [item] });
}
