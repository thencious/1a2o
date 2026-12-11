"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import "@xterm/xterm/css/xterm.css";
import { agentCommandAction } from "@/utils/actions/agents";
import { getActionErrorMessage } from "@/utils/error";

export type AgentTerminalHandle = {
  key: (data: string) => void;
  focus: () => void;
};
export type AgentTerminalStatus =
  | "Connecting"
  | "Connected"
  | "Reconnecting"
  | "Disconnected"
  | "CLI exited";

export const AgentTerminal = forwardRef<
  AgentTerminalHandle,
  {
    id: string;
    threadId: string;
    onError: (message: string) => void;
    onStatus: (status: AgentTerminalStatus) => void;
    onSession: (panel: {
      chat_id: string;
      chat_title: string;
      new_chat?: boolean;
    }) => void;
  }
>(function AgentTerminal({ id, threadId, onError, onStatus, onSession }, ref) {
  const host = useRef<HTMLDivElement>(null),
    pane = useRef<HTMLDivElement>(null),
    socket = useRef<WebSocket | null>(null),
    focus = useRef<(() => void) | null>(null);
  const focusRequested = useRef(false);
  const retained = useRef<{ host: HTMLDivElement; dispose: () => void } | null>(
    null,
  );
  const errorHandler = useRef(onError);
  errorHandler.current = onError;
  const statusHandler = useRef(onStatus);
  statusHandler.current = onStatus;
  const sessionHandler = useRef(onSession);
  sessionHandler.current = onSession;
  useImperativeHandle(
    ref,
    () => ({
      key: (data) => {
        if (socket.current?.readyState === WebSocket.OPEN)
          socket.current.send(JSON.stringify({ type: "input", data }));
      },
      focus: () => focus.current?.(),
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
      const send = (data: string) => {
        if (socket.current?.readyState === WebSocket.OPEN && !exited)
          socket.current.send(JSON.stringify({ type: "input", data }));
      };
      const resize = () => {
        if (!element.clientWidth || !element.clientHeight || awaitingSnapshot)
          return;
        const dimensions = fit.proposeDimensions();
        if (!dimensions || dimensions.cols < 10 || dimensions.rows < 4) return;
        const { cols, rows } = dimensions;
        if (terminal.cols !== cols || terminal.rows !== rows)
          terminal.resize(cols, rows);
        const size = `${cols}:${rows}`;
        if (socket.current?.readyState !== WebSocket.OPEN || size === lastSize)
          return;
        socket.current.send(JSON.stringify({ type: "resize", cols, rows }));
        lastSize = size;
      };
      const observer = new ResizeObserver(resize);
      observer.observe(element);
      const input = terminal.onData(send);
      terminal.attachCustomKeyEventHandler((event) => {
        if (event.type !== "keydown") return true;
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
          send(keys[event.key]);
          return false;
        }
        return true;
      });
      function retry() {
        if (disposed || exited) return;
        if (attempts >= 5) {
          statusHandler.current("Disconnected");
          return;
        }
        statusHandler.current("Reconnecting");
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
          const endpoint = new URL((result.data as { url: string }).url);
          endpoint.host = window.location.host;
          endpoint.protocol =
            window.location.protocol === "https:" ? "wss:" : "ws:";
          endpoint.pathname = "/api/local-agents-terminal";
          const ws = new WebSocket(endpoint);
          socket.current = ws;
          awaitingSnapshot = true;
          let initialOutput = true;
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
                    resize();
                    if (restorePosition > 0)
                      terminal.scrollToLine(
                        terminal.buffer.active.baseY - restorePosition,
                      );
                    statusHandler.current(exited ? "CLI exited" : "Connected");
                  });
                  return;
                }
                terminal.write(message.data);
              }
              if (message.type === "session")
                sessionHandler.current(message.panel);
              if (message.type === "error")
                errorHandler.current(message.message);
              if (message.type === "exit") {
                exited = true;
                statusHandler.current("CLI exited");
                terminal.write(`\r\n[CLI exited: ${message.code}]\r\n`);
              }
            } catch {}
          };
          ws.onclose = () => {
            if (socket.current !== ws) return;
            socket.current = null;
            awaitingSnapshot = false;
            retry();
          };
        } catch (error) {
          if (!disposed && !connectedBefore && attempts === 0)
            errorHandler.current(
              error instanceof Error
                ? error.message
                : "Could not connect to the CLI",
            );
          retry();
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
          statusHandler.current("Connecting");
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
        focus.current = null;
        wheelTarget.removeEventListener("wheel", scrollHistory, true);
        observer.disconnect();
        input.dispose();
        terminal.dispose();
      };
      resize();
      statusHandler.current("Connecting");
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
      if (!disposed) errorHandler.current(error.message);
    });
    return disposeIfRemoved;
  }, [id, threadId]);
  return (
    <div
      ref={pane}
      role="group"
      aria-label="Agent terminal"
      className="relative min-h-0 flex-1 overflow-hidden bg-[#171717] p-1"
      onClick={() => {
        if (focus.current) {
          focus.current();
        } else {
          focusRequested.current = true;
        }
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div ref={host} className="absolute inset-1" />
    </div>
  );
});
