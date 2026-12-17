"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useCallback,
  type RefObject,
} from "react";
import { CodexTurnOutput, type CodexItem as Item } from "./CodexOutput";
import { CodexArtifactContext } from "./artifact-files";
import { CodexElicitation, type Elicitation } from "./CodexElicitation";
import { turnActivity, type AgentActivity } from "./agent-activity";
import { CodexComposer } from "./CodexComposer";
import { Button } from "@/components/ui/button";
import { agentSocketUrl, command, type AgentConnection } from "./agent-command";

type PlanStep = {
  step: string;
  status: "pending" | "inProgress" | "completed";
};
type Turn = {
  id: string;
  status?: string;
  startedAt?: number | null;
  items: Item[];
  plan?: PlanStep[];
};
type Question = {
  id: string;
  question: string;
  options?: { label: string; description: string }[] | null;
};
type ServerEvent = {
  id?: string | number;
  method: string;
  params: Elicitation & {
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
    status?: { type: string };
  };
};

import type { ModelChoice } from "./agent-schedules";
import type { ThreadComposer } from "./thread-composer";

export function AgentConversation({
  id,
  threadId,
  active,
  composer,
  onModel,
  inputRef,
  nativeActivity,
  dropVersion,
  takeDroppedFiles,
  onStatus,
  generation,
}: {
  id: string;
  threadId: string;
  active: boolean;
  composer: ThreadComposer;
  onModel?: (selection: ModelChoice) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  nativeActivity?: AgentActivity;
  dropVersion?: number;
  takeDroppedFiles?: () => File[];
  onStatus: (connection: AgentConnection) => void;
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
  const [quote, setQuote] = useState("");
  const transcript = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [prompts, setPrompts] = useState<ServerEvent[]>([]);
  const [cursor, setCursor] = useState<string>();

  const [pending, setPending] = useState<string>();
  const requestInFlight = useRef<string | undefined>(undefined);
  const [connected, setConnected] = useState(false);
  const [remoteActive, setRemoteActive] = useState(false);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    let disposed = false;
    let connection: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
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
        });
        if (disposed) return;
        const ws = new WebSocket(agentSocketUrl(url));
        socket.current = connection = ws;
        let connectionError = "";
        ws.onmessage = ({ data }) => {
          if (disposed) return;
          const message = JSON.parse(data);
          if (message.type === "ready") {
            attempts = 0;
            setSettings({
              model: message.model || "",
              effort: message.effort || "",
              cwd: message.cwd || "",
            });
            setTurns(message.turns);
            setCursor(message.cursor ?? undefined);
            setRemoteActive(message.status?.type === "active");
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
            } else {
              requestInFlight.current = undefined;
              setPending(undefined);
            }
            // File actions report failures beside the file or inside the preview.
            if (
              message.action === "artifact" ||
              message.action === "openArtifactFolder"
            )
              return;
            if (message.error) setFailure(message.error);
            else if (message.action === "send" || message.action === "steer") {
              if (message.result?.turn)
                setTurns((old) => mergeTurn(old, message.result.turn));
            } else if (message.action === "older") {
              follow.current = false;
              const older: Turn[] = message.result.data;
              setTurns((old) => [
                ...older
                  .slice()
                  .reverse()
                  .filter((turn) => !old.some(({ id }) => id === turn.id)),
                ...old,
              ]);
              setCursor(message.result.nextCursor ?? undefined);
            }
          } else if (message.type === "event") {
            const event: ServerEvent = message.event;
            const { params } = event;
            if (event.method.startsWith("thread/realtime/")) {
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
                  [
                    usage.last.totalTokens?.toLocaleString(),
                    usage.modelContextWindow?.toLocaleString(),
                  ]
                    .filter(Boolean)
                    .join(" / ") + " tokens",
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
            } else if (event.method === "error" && params.error?.message) {
              setFailure(params.error.message);
            } else if (
              params.turn &&
              (event.method === "turn/started" ||
                event.method === "turn/completed")
            ) {
              setTurns((old) => mergeTurn(old, params.turn!));
              if (event.method === "turn/completed") setRemoteActive(false);
            } else if (params.turnId) {
              setTurns((old) => updateItem(old, event));
            }
          }
        };
        ws.onclose = (event) => {
          if (disposed) return;
          socket.current = null;
          for (const waiter of waiters.current.values())
            waiter.reject(
              new Error(
                "Connection lost. Check the conversation before retrying.",
              ),
            );
          waiters.current.clear();
          setConnected(false);
          if (
            requestInFlight.current === "send" ||
            requestInFlight.current === "steer"
          )
            setFailure(
              "Delivery was interrupted. Check the conversation before retrying.",
            );
          requestInFlight.current = undefined;
          setPending(undefined);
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
    void connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      connection?.close();
      for (const waiter of waiters.current.values())
        waiter.reject(new Error("Conversation closed."));
      waiters.current.clear();
      socket.current = null;
    };
  }, [id, threadId, generation, onStatus]);

  useEffect(() => {
    const box = transcript.current;
    if (active && follow.current && box) box.scrollTop = box.scrollHeight;
  }, [active, turns, prompts, nativeActivity?.label, nativeActivity?.detail]);

  function send(message: object) {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    socket.current.send(JSON.stringify(message));
    return true;
  }

  function request(type: string, payload: object) {
    if (requestInFlight.current || !connected) return;
    if (send({ type, ...payload })) {
      requestInFlight.current = type;
      setFailure("");
      setPending(type);
    }
  }

  const actionGroup = useId();
  const last = turns.at(-1);
  const running = last?.status === "inProgress";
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
                : "Codex did not respond to " + type + ".",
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
  const files = useMemo<
    NonNullable<React.ContextType<typeof CodexArtifactContext>>
  >(
    () => ({
      read: (path) => rpc("artifact", { path }),
      openFolder: (path) => rpc("openArtifactFolder", { path }),
    }),
    [rpc],
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-label="Chat editor">
      <div
        ref={transcript}
        onMouseUp={() => {
          const selection = window.getSelection();
          if (
            selection?.toString().trim() &&
            transcript.current?.contains(selection.anchorNode)
          )
            setQuote(selection.toString().slice(0, 16_000));
        }}
        className="min-h-0 flex-1 overflow-auto px-3 py-2 text-xs"
        onScroll={(event) => {
          const box = event.currentTarget;
          follow.current =
            box.scrollHeight - box.scrollTop - box.clientHeight < 48;
        }}
      >
        {cursor && (
          <Button
            className="mb-2 h-6 px-2 text-[11px]"
            size="sm"
            variant="ghost"
            disabled={!!pending || !connected}
            onClick={() => request("older", { cursor })}
          >
            Earlier messages
          </Button>
        )}
        <CodexArtifactContext.Provider value={files}>
          {turns.map((turn) => (
            <CodexTurnOutput
              key={turn.id}
              items={turn.items}
              actionGroup={actionGroup}
              running={turn === last && running}
            />
          ))}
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
        {active &&
          (nativeActivity || (connected && (running || remoteActive))) && (
            <LiveActivity
              native={nativeActivity}
              onStop={
                connected && running
                  ? () => {
                      composer.setPaused(true);
                      void rpc("stop", { turnId: last.id }).catch((error) =>
                        setFailure(error.message),
                      );
                    }
                  : undefined
              }
              current={turnActivity(
                running ? last.items : [],
                running
                  ? last.plan?.find((step) => step.status === "inProgress")
                      ?.step
                  : undefined,
              )}
              turnStart={running ? last.startedAt : undefined}
            />
          )}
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
        inputRef={inputRef}
        dropVersion={dropVersion}
        takeDroppedFiles={takeDroppedFiles}
        active={active}
        connected={connected}
        busy={!!running || remoteActive}
        turnId={running ? last?.id : undefined}
        turnStatus={last?.status}
        settings={settings}
        usage={usage}
        voiceEvents={voiceEvents}
        prediction={prediction.turnId === last?.id ? prediction.text : ""}
        lastTurnId={last?.id}
        turns={turns}
        rpc={rpc}
        quote={quote}
        clearQuote={() => setQuote("")}
        onError={setFailure}
      />
    </div>
  );
}

function LiveActivity({
  native,
  current,
  turnStart,
  onStop,
}: {
  onStop?: () => void;
  native?: AgentActivity;
  current: AgentActivity;
  turnStart?: number | null;
}) {
  const activity =
    native &&
    (!/^Working[… .]*$/i.test(native.label) || current.label === "Working…")
      ? native
      : current;
  const startedAt =
    current.startedAt ?? (turnStart ? turnStart * 1000 : undefined);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (native?.elapsed || !startedAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [native?.elapsed, startedAt]);
  const seconds = startedAt
    ? Math.max(0, Math.floor((now - startedAt) / 1000))
    : undefined;
  const elapsed =
    native?.elapsed ||
    (seconds === undefined
      ? undefined
      : seconds < 60
        ? `${seconds}s`
        : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`);
  const detail =
    activity.detail ||
    (activity.label === current.label ? current.detail : undefined);
  return (
    <div
      className="min-w-0 py-1 text-muted-foreground"
      aria-label="Agent activity"
    >
      <div className="flex items-center">
        <span role="status" className="truncate">
          {activity.label}
        </span>
        {elapsed && (
          <span className="ml-1.5 shrink-0 tabular-nums">{elapsed}</span>
        )}
        {onStop && (
          <button
            type="button"
            title="Stop Codex"
            aria-label="Stop Codex"
            className="ml-0.5 grid size-5 shrink-0 place-items-center rounded text-foreground hover:bg-muted hover:text-destructive"
            onClick={onStop}
          >
            <span className="size-[7px] rounded-[1px] bg-current" />
          </button>
        )}
      </div>
      {detail && (
        <div title={detail} className="truncate pl-2 font-mono text-[11px]">
          {detail}
        </div>
      )}
    </div>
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
              disabled={answered}
              onClick={() => setAnswered(respond({ decision: "accept" }))}
            >
              Allow for this turn
            </button>
            <button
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
            <label key={question.id} className="block space-y-1">
              <span>{question.question}</span>
              {question.options?.length ? (
                <select
                  name={question.id}
                  required
                  className="block w-full rounded border bg-background p-1"
                >
                  {question.options.map((option) => (
                    <option key={option.label} value={option.label}>
                      {option.label} · {option.description}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  name={question.id}
                  required
                  className="block w-full rounded border bg-background p-1"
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
