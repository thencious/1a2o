"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import "@xterm/xterm/css/xterm.css";
import type { Terminal } from "@xterm/xterm";
import { agentCommandAction } from "@/utils/actions/agents";
import { getActionErrorMessage } from "@/utils/error";
import { agentSocketUrl, type AgentConnection } from "./agent-command";
import { isCodexPromptHint } from "./conversation-drafts";

import { terminalActivity, type AgentActivity } from "./agent-activity";
import { terminalModel } from "./panel-model";
import type { ModelChoice } from "./agent-schedules";
import type { ThreadComposer } from "./thread-composer";

export type AgentTerminalHandle = {
  key: (data: string) => void;
  focus: () => void;
};
export const AgentTerminal = forwardRef<
  AgentTerminalHandle,
  {
    id: string;
    threadId: string;
    composer?: ThreadComposer;
    active?: boolean;
    onActivity?: (activity?: AgentActivity) => void;
    onModel?: (selection: ModelChoice) => void;
    onError: (message: string) => void;
    onStatus: (connection: AgentConnection) => void;
    onSession: (panel: {
      chat_id: string;
      chat_title: string;
      new_chat?: boolean;
    }) => void;
  }
>(function AgentTerminal(
  {
    id,
    threadId,
    composer,
    active = true,
    onActivity,
    onModel,
    onError,
    onStatus,
    onSession,
  },
  ref,
) {
  const host = useRef<HTMLDivElement>(null),
    pane = useRef<HTMLDivElement>(null),
    socket = useRef<WebSocket | null>(null),
    focus = useRef<(() => void) | null>(null);
  const modelHandler = useRef(onModel);
  modelHandler.current = onModel;
  const activityHandler = useRef(onActivity);
  activityHandler.current = onActivity;
  const activeEditor = useRef(active);
  activeEditor.current = active;
  const syncEditor = useRef<() => void>(() => {});
  useEffect(() => {
    if (active) syncEditor.current();
  }, [active]);
  const focusRequested = useRef(false);
  const writeInput = useRef<((data: string) => void) | null>(null);
  const retained = useRef<{ host: HTMLDivElement; dispose: () => void } | null>(
    null,
  );
  const errorHandler = useRef(onError);
  errorHandler.current = onError;
  const statusHandler = useRef(onStatus);
  statusHandler.current = onStatus;
  const sessionHandler = useRef(onSession);
  sessionHandler.current = onSession;
  function focusTerminal() {
    if (focus.current) focus.current();
    else focusRequested.current = true;
  }
  useImperativeHandle(
    ref,
    () => ({
      key: (data) => {
        writeInput.current?.(data);
      },
      focus: focusTerminal,
    }),
    [],
  );
  useEffect(() => {
    if (!threadId || !host.current) return;
    const element = host.current;
    const wheelTarget = pane.current ?? element;
    const disposeIfRemoved = () => {
      if (element.isConnected) return;
      retained.current?.dispose();
      retained.current = null;
    };
    if (retained.current?.host === element) return disposeIfRemoved;
    let disposed = false,
      cleanup: () => void = () => {};
    async function open() {
      const [{ Terminal }, { FitAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
      ]);
      if (disposed || !element.isConnected) return;
      const terminal = new Terminal({
        fontFamily: "Cascadia Mono, Consolas, monospace",
        fontSize: 12,
        cursorBlink: true,
        scrollback: 10_000,
        scrollOnUserInput: true,
        allowProposedApi: false,
        theme: {
          background: "#171717",
          foreground: "#d4d4d4",
          cursor: "#e5e5e5",
        },
      });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open(element);
      if (focusRequested.current) {
        focusRequested.current = false;
        terminal.textarea?.focus({ preventScroll: true });
      }
      let connectedBefore = false;
      let exited = false;
      let attempts = 0;
      let retryTimer: number | undefined;
      let isConnecting = false;
      let awaitingSnapshot = false;
      let lastSize = "";
      let managedResize = false;
      // A Windows console cursor query must be answered by the terminal
      // holding the PTY's geometry, exactly once.
      terminal.parser.registerCsiHandler({ final: "n" }, () => managedResize);
      terminal.parser.registerCsiHandler(
        { prefix: "?", final: "n" },
        () => managedResize,
      );
      const paste = (event: ClipboardEvent) => {
        const text = event.clipboardData?.getData("text/plain");
        if (!text) return;
        event.preventDefault();
        event.stopPropagation();
        // The paste must reach Codex as text, even if it contains escape codes.
        const safe = text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
        if (
          awaitingSnapshot ||
          !connectedBefore ||
          !socket.current ||
          socket.current.readyState !== WebSocket.OPEN
        )
          pending.push({ paste: safe });
        else terminal.paste(safe);
      };
      element.addEventListener("paste", paste, true);
      // Only unsent input is buffered. Replaying a previously sent Enter
      // after a disconnect could submit the same command twice.
      const pending: (
        | { data: string; submittedPrompt?: string }
        | { paste: string }
      )[] = [];
      let inputRevision = 0;
      const send = (
        data: string,
        submittedPrompt = data === "\r" ? readDraft() : undefined,
      ) => {
        if (exited || disposed) return;
        if (awaitingSnapshot || socket.current?.readyState !== WebSocket.OPEN) {
          pending.push({ data, submittedPrompt });
          return;
        }
        if (submittedPrompt) composer?.terminalSubmitted(submittedPrompt);
        socket.current.send(JSON.stringify({ type: "input", data }));
      };
      writeInput.current = send;
      const resize = () => {
        if (!element.clientWidth || !element.clientHeight || awaitingSnapshot)
          return;
        const dimensions = fit.proposeDimensions();
        if (!dimensions || dimensions.cols < 10 || dimensions.rows < 4) return;
        const { cols, rows } = dimensions;
        if (
          connectedBefore &&
          !managedResize &&
          (terminal.cols !== cols || terminal.rows !== rows)
        )
          terminal.resize(cols, rows);
        const size = `${cols}:${rows}`;
        if (socket.current?.readyState !== WebSocket.OPEN || size === lastSize)
          return;
        socket.current.send(JSON.stringify({ type: "resize", cols, rows }));
        lastSize = size;
      };
      const observer = new ResizeObserver(resize);
      observer.observe(element);
      // Bracketed pastes can be displayed as a compact placeholder by the CLI.
      // Keep their contents only for this live prompt.
      const pastes: string[] = [];
      let typed = "";
      let caret = 0;
      const insertTyped = (value: string) => {
        typed = typed.slice(0, caret) + value + typed.slice(caret);
        caret += value.length;
      };
      let pendingDraft: { previous: string; next: string } | undefined;
      function readDraft(prompt = readCodexPrompt(terminal)) {
        if (!prompt) return;
        let pasteIndex = 0;
        const text = prompt.text.replace(
          /\[Pasted (?:Content|Text)\s+(\d+)\s+chars?\](?:\s*#\d+)?/gi,
          (label, count) => {
            const i = pastes.findIndex(
              (value, idx) =>
                idx >= pasteIndex &&
                (Array.from(value).length === Number(count) ||
                  value.length === Number(count)),
            );
            if (i < 0) return label;
            pasteIndex = i + 1;
            return pastes[i];
          },
        );
        // The TUI wraps text itself. Use the original spacing when the visible
        // text confirms that the simple input stream still matches the editor.
        const compact = (value: string) => value.replace(/\s/g, "");
        const current =
          typed && compact(typed) === compact(text)
            ? typed
            : isCodexPromptHint(text)
              ? ""
              : text;
        if (pendingDraft?.previous === current) return pendingDraft.next;
        pendingDraft = undefined;
        return current;
      }
      function replaceDraft(value: string, expected: string) {
        const previous = readDraft();
        if (previous === value) return true;
        if (
          previous === undefined ||
          previous !== expected ||
          exited ||
          disposed ||
          awaitingSnapshot ||
          socket.current?.readyState !== WebSocket.OPEN
        )
          return false;
        const data = draftReplacementInput(previous, value);
        if (data === undefined) return false;
        send(data);
        typed = value;
        caret = value.length;
        pastes.length = 0;
        if (value) pastes.push(value);
        pendingDraft = { previous, next: value };
        return true;
      }
      let lastActivity = "";
      function publishActivity() {
        if (!activityHandler.current || disposed) return;
        const activity = terminalActivity(terminal);
        const key = JSON.stringify(activity ?? null);
        if (key === lastActivity) return;
        lastActivity = key;
        activityHandler.current(activity);
      }
      let lastModel: ModelChoice | undefined;
      let lastPrompt: string | undefined;
      let edited = false;
      let restoreOnAttach = true;
      async function observePrompt(force = false) {
        publishActivity();
        if (modelHandler.current && !disposed && !awaitingSnapshot) {
          const selection = terminalModel(terminal);
          if (
            selection &&
            (selection.model !== lastModel?.model ||
              selection.effort !== lastModel.effort)
          ) {
            lastModel = selection;
            modelHandler.current(selection);
          }
        }
        if (!composer || disposed || awaitingSnapshot) return;
        const prompt = readCodexPrompt(terminal);
        if (!prompt) return;
        const text = readDraft(prompt);
        const restore = force || restoreOnAttach;
        if (text === undefined || (!restore && text === lastPrompt)) return;
        restoreOnAttach = false;
        const revision = inputRevision;
        const clearedLivePrompt =
          !restore && activeEditor.current && !!lastPrompt && !text;
        lastPrompt = text;
        const userEdit = edited || clearedLivePrompt;
        edited = false;
        await composer.observe(text, userEdit, prompt.text);
        // Only an editor handoff or initial attachment may write a saved draft
        // into the PTY. Live output is authoritative, even on an empty prompt.
        if (
          !restore ||
          revision !== inputRevision ||
          disposed ||
          !activeEditor.current ||
          text !== readDraft()
        )
          return;
        const saved = composer.snapshot().draft.text;
        if (saved !== text && !replaceDraft(saved, text))
          errorHandler.current(
            "Your draft is saved in Chat editor. The CLI prompt could not accept it.",
          );
      }
      syncEditor.current = () => {
        void observePrompt(true);
      };
      const input = terminal.onData((data) => {
        const submittedPrompt = data === "\r" ? readDraft() : undefined;
        ++inputRevision;
        edited = true;
        pendingDraft = undefined;
        if (data === "\r" || data === "\x03") {
          typed = "";
          caret = 0;
          pastes.length = 0;
        } else if (readCodexPrompt(terminal)) {
          if (data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~")) {
            const value = data.slice(6, -6).replace(/\r\n?/g, "\n");
            pastes.push(value);
            insertTyped(value);
          } else if (
            data === "\x1b[D" ||
            data === "\x1bOD" ||
            data === "\x7f"
          ) {
            const previous =
              caret - (Array.from(typed.slice(0, caret)).at(-1)?.length ?? 0);
            if (data === "\x7f")
              typed = typed.slice(0, previous) + typed.slice(caret);
            caret = previous;
          } else if (data === "\x1b[C" || data === "\x1bOC") {
            caret += String.fromCodePoint(typed.codePointAt(caret) ?? 0).length;
            caret = Math.min(caret, typed.length);
          } else if (!/[\x00-\x1f\x7f]/.test(data)) insertTyped(data);
          else {
            typed = "";
            caret = 0;
          }
        }
        send(data, submittedPrompt);
      });
      terminal.attachCustomKeyEventHandler((event) => {
        if (event.type !== "keydown") return true;
        const key = event.key.toLowerCase();
        if ((event.ctrlKey || event.metaKey) && !event.altKey) {
          if (key === "c" && terminal.hasSelection()) {
            // Prevent xterm from sending an interrupt when copying selected text.
            if (navigator.clipboard?.writeText) {
              event.preventDefault();
              void navigator.clipboard
                .writeText(terminal.getSelection())
                .catch(() => {
                  document.execCommand("copy");
                });
            }
            return false;
          }
          if (key === "v") return false;
        }
        const keys: Record<string, string> = {
          ArrowLeft: "\x1b[1;2D",
          ArrowUp: "\x1b[1;2A",
          ArrowDown: "\x1b[1;2B",
          ArrowRight: "\x1b[1;2C",
          Enter: "\x1b[13;2u",
        };
        if (
          event.shiftKey &&
          !event.ctrlKey &&
          !event.altKey &&
          keys[event.key]
        ) {
          event.preventDefault();
          terminal.scrollToBottom();
          if (event.key === "Enter") insertTyped("\n");
          send(keys[event.key]);
          return false;
        }
        return true;
      });
      function retry(detail: string) {
        if (disposed || exited) return;
        if (attempts >= 5) {
          statusHandler.current({ status: "Disconnected", detail });
          return;
        }
        statusHandler.current({ status: "Reconnecting", detail });
        retryTimer = window.setTimeout(
          () => {
            retryTimer = undefined;
            connect();
          },
          Math.min(500 * 2 ** attempts++, 8000),
        );
      }
      async function connect() {
        if (disposed || exited || isConnecting || socket.current) return;
        isConnecting = true;
        try {
          const result = await agentCommandAction({ op: "connect", id });
          if (disposed) return;
          if (!result?.data)
            throw new Error(getActionErrorMessage(result ?? {}));
          const ws = new WebSocket(
            agentSocketUrl((result.data as { url: string }).url),
          );
          socket.current = ws;
          awaitingSnapshot = true;
          let initialOutput = true;
          let connectionError = "";
          ws.onopen = () => {
            lastSize = "";
            resize();
          };
          ws.onmessage = (event) => {
            if (disposed || socket.current !== ws) return;
            try {
              const message = JSON.parse(event.data);
              if (message.type === "output") {
                if (initialOutput) {
                  initialOutput = false;
                  managedResize = message.managedResize === true;
                  attempts = 0;
                  const { baseY, viewportY } = terminal.buffer.active;
                  const restorePosition = baseY - viewportY;
                  const reset = connectedBefore ? "\x1bc" : "";
                  connectedBefore = true;
                  if (
                    Number.isInteger(message.cols) &&
                    Number.isInteger(message.rows) &&
                    message.cols >= 10 &&
                    message.cols <= 500 &&
                    message.rows >= 4 &&
                    message.rows <= 300
                  ) {
                    terminal.resize(message.cols, message.rows);
                  }
                  terminal.write(reset + message.data, () => {
                    if (disposed || socket.current !== ws) return;
                    awaitingSnapshot = false;
                    void observePrompt(true);
                    resize();
                    for (const item of pending.splice(0)) {
                      if ("paste" in item) terminal.paste(item.paste);
                      else send(item.data, item.submittedPrompt);
                    }
                    if (restorePosition > 0)
                      terminal.scrollToLine(
                        terminal.buffer.active.baseY - restorePosition,
                      );
                    if (!exited) statusHandler.current({ status: "Connected" });
                  });
                  return;
                }
                terminal.write(message.data, () => {
                  if (socket.current === ws) void observePrompt();
                });
              }
              if (
                message.type === "resize" &&
                managedResize &&
                Number.isInteger(message.cols) &&
                Number.isInteger(message.rows) &&
                message.cols >= 10 &&
                message.cols <= 500 &&
                message.rows >= 4 &&
                message.rows <= 300
              ) {
                // Older output uses the previous geometry. Apply the server's
                // resize between that output and its next ConPTY frame.
                terminal.write("", () => {
                  if (socket.current === ws)
                    terminal.resize(message.cols, message.rows);
                });
              }
              if (message.type === "session")
                sessionHandler.current(message.panel);
              if (message.type === "error") {
                if (initialOutput) connectionError = message.message;
                else errorHandler.current(message.message);
              }
              if (message.type === "exit") {
                exited = true;
                statusHandler.current({
                  status: "CLI exited",
                  detail: `Exit code ${message.code}`,
                });
              }
            } catch {}
          };
          ws.onclose = (event) => {
            if (socket.current !== ws) return;
            socket.current = null;
            awaitingSnapshot = false;
            retry(
              connectionError ||
                event.reason ||
                "The terminal connection closed.",
            );
          };
        } catch (error) {
          retry(
            error instanceof Error
              ? error.message
              : "Could not connect to the CLI.",
          );
        } finally {
          isConnecting = false;
        }
      }
      focus.current = () => {
        terminal.textarea?.focus({ preventScroll: true });
        if (
          !socket.current &&
          !isConnecting &&
          retryTimer === undefined &&
          !exited
        ) {
          attempts = 0;
          statusHandler.current({ status: "Connecting" });
          connect();
        }
      };
      let remainingRows = 0;
      const scrollHistory = (event: WheelEvent) => {
        if (!event.deltaY || event.ctrlKey || event.metaKey) return;
        focus.current?.();
        const buffer = terminal.buffer.active;
        if (buffer.type !== "normal" || !buffer.baseY || !element.clientHeight)
          return;
        // xterm's mouse wheel normalization caps large deltas. Use the
        // browser's unmodified distance when browsing normal scrollback.
        const rowHeight = element.clientHeight / terminal.rows;
        const rows =
          event.deltaMode === WheelEvent.DOM_DELTA_LINE
            ? event.deltaY
            : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
              ? event.deltaY * terminal.rows
              : event.deltaY / rowHeight;
        remainingRows += rows;
        const wholeRows = Math.trunc(remainingRows);
        remainingRows -= wholeRows;
        if (wholeRows) terminal.scrollLines(wholeRows);
        event.preventDefault();
        event.stopPropagation();
      };
      wheelTarget.addEventListener("wheel", scrollHistory, {
        capture: true,
        passive: false,
      });
      cleanup = () => {
        window.clearTimeout(retryTimer);
        const ws = socket.current;
        socket.current = null;
        ws?.close();
        syncEditor.current = () => {};
        writeInput.current = null;
        pending.length = 0;
        element.removeEventListener("paste", paste, true);
        focus.current = null;
        wheelTarget.removeEventListener("wheel", scrollHistory, true);
        observer.disconnect();
        input.dispose();
        terminal.dispose();
      };
      resize();
      statusHandler.current({ status: "Connecting" });
      connect();
    }
    retained.current = {
      host: element,
      dispose: () => {
        disposed = true;
        cleanup();
        socket.current = null;
      },
    };
    open().catch((error) => {
      cleanup();
      if (!disposed)
        statusHandler.current({
          status: "Disconnected",
          detail: error.message,
        });
    });
    return disposeIfRemoved;
  }, [id, threadId, composer]);
  return (
    <div
      ref={pane}
      role="group"
      aria-label="Agent terminal"
      className="relative min-h-0 flex-1 overflow-hidden bg-[#171717] p-1"
      onClick={focusTerminal}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div ref={host} className="absolute inset-1" />
    </div>
  );
});

function draftReplacementInput(previous: string, value: string) {
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(value)) return;
  // Codex kills up to the current line boundary, then the newline on the next
  // keystroke. Clear both sides of the cursor before a single bracketed paste.
  const strokes = previous ? 2 * previous.split("\n").length : 0;
  if (2 * strokes + value.length + 12 > 200_000) return;
  return (
    "\x15".repeat(strokes) +
    "\x0b".repeat(strokes) +
    (value ? "\x1b[200~" + value + "\x1b[201~" : "")
  );
}

// Only read the editable prompt containing the live cursor. A submitted user
// message in scrollback uses the same glyph but has no cursor in its block.
function readCodexPrompt(terminal: Terminal): { text: string } | undefined {
  const buffer = terminal.buffer.active;
  const cursor = buffer.baseY + buffer.cursorY;
  for (let row = cursor; row >= buffer.baseY; row--) {
    const line = buffer.getLine(row);
    if (!line) return;
    const contents = line.translateToString(true).trimEnd();
    if (!/^›(?: |$)/u.test(contents)) {
      if (!contents.startsWith("  ") && !line.isWrapped && row !== cursor)
        return;
      continue;
    }
    if (line.getCell(0)?.isDim()) return;
    const first = line.getCell(2);
    // A repaint or terminal replay can move the cursor independently of the hint.
    if (first?.isDim()) return { text: "" };
    let text = contents.slice(2);
    for (let next = row + 1; next < buffer.baseY + terminal.rows; next++) {
      const continuation = buffer.getLine(next);
      if (!continuation) break;
      const value = continuation.translateToString(true).trimEnd();
      if (/^[─━]{3}/u.test(value) || /^›(?: |$)/u.test(value)) break;
      if (!value && next > cursor) break;
      if (continuation.isWrapped && !value.startsWith("  ")) {
        text += value;
        continue;
      }
      if (value && !value.startsWith("  ")) break;
      const cell = continuation.getCell(2);
      if (next > cursor && (cell?.isDim() || cell?.isBold())) break;
      text += "\n" + value.slice(2);
    }
    return { text };
  }
}
