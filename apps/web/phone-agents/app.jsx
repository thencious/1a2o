import { createRoot } from "react-dom/client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Link2Off,
  LoaderCircle,
  Monitor,
  RefreshCw,
  Search,
  Square,
  SquareTerminal,
  X,
} from "lucide-react";
import { pixelAvatar } from "../utils/agents/pixel-avatar.ts";
import { AgentTitle } from "../components/agents/AgentTitle.tsx";
import { createWorkspace } from "./workspace.mjs";
import { Markdown } from "./Markdown.jsx";
import "./app.css";

function Avatar({ thread }) {
  const image = pixelAvatar(thread);
  return (
    <svg
      className="avatar"
      style={{ background: image.background }}
      viewBox="0 0 7 7"
      aria-hidden="true"
    >
      <path fill={image.foreground} d={image.path} />
    </svg>
  );
}

function Connection({ state, workspace }) {
  if (state.status === "connected") return null;
  const waiting = ["connecting", "pairing"].includes(state.status);
  return (
    <div className="connection" role="status">
      {waiting ? <LoaderCircle className="spin" /> : <Monitor />}
      <span>
        {state.status === "pairing"
          ? "Pairing with your PC…"
          : waiting
            ? "Connecting to your PC…"
            : state.status === "unavailable"
              ? "Open Agents on the PC to reconnect."
              : "Can’t reach your PC. Make sure it’s awake and online."}
      </span>
      {!waiting && (
        <button type="button" onClick={workspace.retry}>
          Retry
        </button>
      )}
    </div>
  );
}

function PanelList({ state, workspace }) {
  const { panels, search } = state;
  const [showMenu, menu] = useState(false);
  const filtered = panels?.filter((p) =>
    p.title.toLowerCase().includes(search.trim().toLowerCase()),
  );
  useEffect(() => {
    const timer = setInterval(workspace.refresh, 20_000);
    return () => clearInterval(timer);
  }, [workspace]);
  return (
    <>
      <header>
        <button
          type="button"
          aria-label="Close Agents"
          onClick={workspace.back}
        >
          <ArrowLeft />
        </button>
        <h1>Agents</h1>
        <button
          type="button"
          aria-label="Connection options"
          aria-expanded={showMenu}
          onClick={() => menu(!showMenu)}
        >
          <Ellipsis />
        </button>
      </header>
      {showMenu && (
        <>
          <button
            type="button"
            className="scrim"
            aria-label="Close menu"
            onClick={() => menu(false)}
          />
          <div className="popover">
            <button
              type="button"
              onClick={() => {
                menu(false);
                workspace.retry();
              }}
            >
              <RefreshCw />
              Reconnect
            </button>
            <button
              type="button"
              onClick={() => {
                menu(false);
                workspace.forget();
              }}
            >
              <Link2Off />
              Forget PC
            </button>
          </div>
        </>
      )}
      <Connection state={state} workspace={workspace} />
      {state.error && <p role="alert">{state.error}</p>}
      {panels && (panels.length > 5 || search) && (
        <div className="search">
          <Search />
          <input
            aria-label="Search agents"
            autoComplete="off"
            value={search}
            onChange={(e) => workspace.search(e.target.value)}
            placeholder="Search agents"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => workspace.search("")}
            >
              <X />
            </button>
          )}
        </div>
      )}
      {panels?.length > 0 && (
        <div className="section">
          <span>Open on PC</span>
          {state.status === "connected" && (
            <span className="online">
              <i />
              Connected
            </span>
          )}
        </div>
      )}
      <main className="panels">
        {filtered?.map((p) => (
          <button type="button" key={p.id} onClick={() => workspace.open(p)}>
            <Avatar thread={p.thread} />
            <span>{p.title}</span>
            <ChevronRight />
          </button>
        ))}
        {filtered?.length === 0 && (
          <div className="empty">
            <SquareTerminal />
            {panels.length
              ? "No matching agents"
              : "Open a Codex chat in Agents on your PC to see it here."}
          </div>
        )}
        {!panels && state.status === "offline" && (
          <div className="empty">
            <span>Using a new PC?</span>
            <button type="button" onClick={workspace.forget}>
              Pair again
            </button>
          </div>
        )}
      </main>
    </>
  );
}

function Transcript({ state, workspace }) {
  const [jump, showJump] = useState(false);
  const scroll = useRef(null);
  const follow = useRef(true);
  const anchor = useRef(null);
  function checkEarlier() {
    const el = scroll.current;
    if (!state.older && state.ready && state.more && el.scrollTop < 220) {
      anchor.current = { height: el.scrollHeight, top: el.scrollTop };
      workspace.earlier();
    }
  }
  const bottom = useCallback(() => {
    const el = scroll.current;
    follow.current = true;
    el.scrollTop = el.scrollHeight;
    showJump(false);
  }, []);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (anchor.current && !state.older) {
      el.scrollTop =
        anchor.current.top + el.scrollHeight - anchor.current.height;
      anchor.current = null;
    } else if (follow.current) bottom();
    checkEarlier();
  });
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (follow.current) bottom();
    });
    observer.observe(scroll.current);
    return () => observer.disconnect();
  }, [bottom]);
  return (
    <div className="transcript">
      <main
        className="messages"
        ref={scroll}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current =
            el.scrollHeight - el.clientHeight - el.scrollTop < 64;
          showJump(!follow.current);
          if (anchor.current && state.older) anchor.current.top = el.scrollTop;
          checkEarlier();
        }}
      >
        {!state.ready && state.status === "connected" && (
          <div className="loading">
            <LoaderCircle className="spin" />
            Opening chat…
          </div>
        )}
        {state.older && (
          <div className="earlier">
            <LoaderCircle
              className="spin"
              aria-label="Loading earlier messages"
            />
          </div>
        )}
        {state.ready && !state.items.length && !state.busy && (
          <div className="empty">Send the first message to this agent.</div>
        )}
        {state.items.map((item) => (
          <article
            key={item.id}
            className={item.role}
            aria-label={item.role === "user" ? "You" : "Codex"}
          >
            {item.role === "user" ? item.text : <Markdown text={item.text} />}
          </article>
        ))}
        {state.busy && (
          <div className="working" role="status">
            <i />
            {state.activity || "Working…"}
          </div>
        )}
      </main>
      {jump && (
        <button
          type="button"
          className="jump"
          aria-label="Jump to latest message"
          onClick={bottom}
        >
          <ArrowDown />
        </button>
      )}
    </div>
  );
}

function Composer({ state, workspace }) {
  const text = state.drafts[state.panel.thread] || "";
  const area = useRef(null);
  useLayoutEffect(() => {
    area.current.style.height = "auto";
    if (text) area.current.style.height = `${area.current.scrollHeight}px`;
  }, [text]);
  const stop = state.canStop && !text.trim();
  const model = state.models.find((row) => row.id === state.model);
  const enabled =
    state.ready &&
    !state.pending &&
    (stop || (text.trim() && (!state.busy || state.canStop)));
  const send = () => {
    if (enabled) workspace.issue(stop ? "stop" : "send");
  };
  return (
    <footer>
      {state.attention && (
        <p role="alert">Codex needs an answer or approval on the PC.</p>
      )}
      {state.error && (
        <div className="connection">
          <span>{state.error}</span>
          {!state.ready && state.status === "connected" && (
            <button type="button" onClick={workspace.retry}>
              Retry
            </button>
          )}
        </div>
      )}
      <div className="composer">
        <textarea
          ref={area}
          rows="1"
          maxLength={32_000}
          value={text}
          placeholder={state.busy ? "Steer this agent…" : "Message Codex"}
          aria-label="Message Codex"
          onChange={(e) => workspace.edit(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.nativeEvent.isComposing &&
              (e.ctrlKey || e.metaKey) &&
              !stop
            ) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button
          type="button"
          className="send"
          aria-label={stop ? "Stop agent" : state.busy ? "Steer agent" : "Send"}
          disabled={!enabled}
          onClick={send}
        >
          {state.pending ? (
            <LoaderCircle className="spin" />
          ) : stop ? (
            <Square fill="currentColor" size={16} />
          ) : (
            <ArrowUp />
          )}
        </button>
      </div>
      {model ? (
        <div className="options">
          <label>
            <span>{model.name}</span>
            <ChevronDown size={13} />
            <select
              aria-label="Model"
              value={model.id}
              disabled={!state.ready || state.busy}
              onChange={(e) => workspace.select(e.target.value)}
            >
              {state.models.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          {model.levels.length > 0 && (
            <label>
              <span>{state.effort}</span>
              <ChevronDown size={13} />
              <select
                aria-label="Thinking level"
                value={state.effort}
                disabled={!state.ready || state.busy}
                onChange={(e) => workspace.select(model.id, e.target.value)}
              >
                {model.levels.map((level) => (
                  <option key={level}>{level}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      ) : (
        (state.model || state.effort) && (
          <small>
            {[state.model, state.effort].filter(Boolean).join(" · ")}
          </small>
        )
      )}
    </footer>
  );
}

function App({ workspace }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot);
  const panel = state.panel;
  if (state.status === "revoked")
    return (
      <div className="empty">
        Your PC disconnected this phone. Use a new code from Settings → Agents
        to pair again.
        <button type="button" onClick={workspace.forget}>
          Pair again
        </button>
        <button type="button" onClick={workspace.back}>
          Back
        </button>
      </div>
    );
  if (state.status === "invalid")
    return (
      <div className="empty">
        Couldn’t pair. Create a fresh code in Settings → Agents on the PC.
        <button type="button" onClick={workspace.setup}>
          Try again
        </button>
      </div>
    );
  return (
    <>
      {state.storageError && (
        <p role="alert">Couldn’t save changes on this phone.</p>
      )}
      {panel ? (
        <div
          className="chat"
          key={panel.thread}
          style={{ "--agent": pixelAvatar(panel.thread).background }}
        >
          <header>
            <button
              type="button"
              aria-label="All agents"
              onClick={workspace.back}
            >
              <ArrowLeft />
            </button>
            <Avatar thread={panel.thread} />
            <div className="heading">
              <h1>
                <AgentTitle
                  title={state.renaming?.name ?? panel.title}
                  onRename={
                    state.ready && !state.renaming
                      ? workspace.rename
                      : undefined
                  }
                />
              </h1>
              <div>
                <i
                  className={state.ready ? (state.busy ? "busy" : "ok") : ""}
                />
                {state.ready
                  ? state.busy
                    ? "Working on PC"
                    : "Connected to PC"
                  : state.status === "connected"
                    ? "Opening…"
                    : "Waiting for PC"}
              </div>
            </div>
            <button
              type="button"
              aria-label="Reconnect"
              onClick={workspace.retry}
            >
              <RefreshCw size={18} />
            </button>
          </header>
          <Connection state={state} workspace={workspace} />
          <Transcript state={state} workspace={workspace} />
          <Composer state={state} workspace={workspace} />
        </div>
      ) : (
        <PanelList state={state} workspace={workspace} />
      )}
    </>
  );
}

function attach(event) {
  if (!event.ports?.length) return;
  window.removeEventListener("message", attach);
  const channel = event.ports[0];
  const workspace = createWorkspace(JSON.parse(event.data), (m) =>
    channel.postMessage(JSON.stringify(m)),
  );
  channel.onmessage = (e) => workspace.event(e.data);
  document.addEventListener("visibilitychange", () =>
    workspace.hide(document.hidden),
  );
  window.addEventListener("online", () => workspace.retry());
  createRoot(document.getElementById("root")).render(
    <App workspace={workspace} />,
  );
  workspace.start();
}
window.addEventListener("message", attach);
