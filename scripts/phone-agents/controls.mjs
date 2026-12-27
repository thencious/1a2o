import { agentEditorCommand } from "../../apps/web/utils/actions/agents.validation.ts";
import { panelTaskIds } from "../local-agents/scheduled-calls.mjs";

// This is the Chat editor protocol, never a terminal or a generic local HTTP proxy.
// Each call is bound to the panel + thread the user actually saw.
const fields = {
  send: ["text", "files", "model", "effort", "serviceTier", "mode"],
  steer: ["text", "files", "turnId"],
  stop: ["turnId"],
  rename: ["name"],
  models: [],
  skills: [],
  plugins: [],
  apps: [],
  mcp: [],
  usage: [],
  goals: [],
  goal: ["objective"],
  pause: [],
  resume: [],
  fork: [],
  review: [],
  compact: [],
  files: ["query"],
  chats: ["query"],
  quoteChat: ["id"],
  predict: ["turnId"],
  older: ["cursor"],
  turnItems: ["turnId", "cursor"],
  savedOutput: ["turnId", "itemId"],
  savedImage: ["turnId", "itemId", "index", "sourceKey"],
  artifact: ["path"],
  openArtifactFolder: ["path"],
  answer: ["requestId", "decision", "action", "content", "answers"],
  voiceStart: ["sdp"],
  voiceStop: [],
};
const idOk = (value) =>
  typeof value === "string" &&
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value);
const available = new Set([
  "scheduled",
  "paused",
  "running",
  "resuming",
  "draft",
  "interrupted",
  "failed",
]);
const browsing = new Set([
  "models",
  "older",
  "turnItems",
  "savedOutput",
  "savedImage",
  "artifact",
  "usage",
  "files",
  "chats",
  "skills",
  "plugins",
  "mcp",
  "quoteChat",
  "goals",
]);
const keep = (obj, keys) =>
  Object.fromEntries(
    keys.filter((key) => obj[key] !== undefined).map((key) => [key, obj[key]]),
  );

function invalid(message = "This agent changed. Refresh and try again.") {
  throw new ControlError(message);
}
export class ControlError extends Error {}

async function action(agents, value) {
  const parsed = agentEditorCommand.safeParse(value);
  if (!parsed.success) invalid("Check the selected agent and timer settings.");
  const input = parsed.data;
  if (input.op === "add" || input.op === "prepare") return { op: input.op };
  if (
    !input.id ||
    ![
      "configure",
      "new",
      "remove",
      "timer",
      "edit_schedule",
      "cancel",
      "pause",
      "editing",
      "send",
    ].includes(input.op)
  )
    invalid();
  const { panels, tasks, schedulerError } = await agents.state();
  const panel = panels.find((p) => p.id === input.id);
  if (!panel || (panel.chat_id || "") !== (input.threadId || "")) invalid();
  if (schedulerError && input.op !== "configure")
    invalid("The scheduler is reconnecting. Try again shortly.");
  const ids = panelTaskIds(panel);
  if (input.taskId && !ids.includes(input.taskId))
    invalid("This call is no longer in the selected agent.");
  if (input.op === "remove") {
    const scheduled = tasks.filter(
      (task) => ids.includes(task.id) && available.has(task.status),
    );
    if (
      scheduled.some(
        (task) =>
          !Array.isArray(value.confirmTasks) ||
          !value.confirmTasks.includes(task.id),
      )
    )
      invalid("Scheduled calls changed. Review this panel before closing it.");
    return keep(input, ["op", "id", "threadId"]);
  }
  if (input.op === "new") {
    if (panel.chat_id) invalid();
    return { op: "new", id: panel.id };
  }
  if (input.op === "configure" || input.op === "edit_schedule") {
    if (!input.settings || (input.op === "edit_schedule" && !input.taskId))
      invalid();
    // A schedule can change its text and options but cannot be retargeted.
    const settings = keep(
      input.settings,
      input.op === "configure"
        ? ["chat_id", "cwd", "cwd_manual", "model", "effort"]
        : ["message", "cwd", "cwd_manual", "model", "effort"],
    );
    if ("chat_id" in settings && !idOk(settings.chat_id)) invalid();
    return { ...keep(input, ["op", "id", "threadId", "taskId"]), settings };
  }
  if (
    !panel.chat_id ||
    (!input.taskId && !(input.op === "timer" && input.append))
  )
    invalid();
  if (input.op === "editing" && typeof input.active !== "boolean") invalid();
  return keep(input, [
    "op",
    "id",
    "threadId",
    "taskId",
    "append",
    "delay",
    "active",
  ]);
}

export function phoneControls({ agents, emit, seen }) {
  let active,
    watch,
    disposed = false,
    lastState,
    reading = false;
  const edits = new Map();
  const publish = (data) => {
    if (!disposed) emit(data);
  };
  const remember = (id) => {
    if (!idOk(id) || seen.has(id)) return false;
    seen.add(id);
    if (seen.size > 2048) seen.delete(seen.values().next().value);
    return true;
  };
  function end(s = active) {
    if (!s || active !== s) return;
    active = undefined;
    s.cancelJoin?.();
    s.socket?.close();
    publish({ type: "ended", stream: s.stream });
  }
  function observe(state) {
    // If the PC opens the thread a phone is reading, join that exact
    // panel on the existing stream without creating a second panel.
    const current = active;
    if (current?.saved && current.ready && !current.join) {
      const live = state.panels.find((p) => p.chat_id === current.thread);
      if (live) void promote(current, live).catch(() => end(current));
    }
    if (
      active &&
      !active.saved &&
      !active.join &&
      !state.panels.some(
        (p) => p.id === active.id && p.chat_id === active.thread,
      )
    )
      end();
    const next = JSON.stringify(state);
    const changed = lastState !== next;
    lastState = next;
    return changed;
  }
  async function refresh() {
    if (disposed || reading) return;
    reading = true;
    try {
      const state = await agents.state({ previews: true });
      if (!disposed && observe(state)) publish({ type: "changed", state });
    } catch {
      if (lastState !== null) publish({ type: "unreachable" });
      lastState = null;
    } finally {
      reading = false;
    }
  }
  function bind(s, socket, onReady) {
    socket.on("error", () => {
      if (s.socket === socket) end(s);
    });
    if (disposed || active !== s) return socket.close();
    const previous = s.socket;
    s.socket = socket;
    previous?.close();
    socket.on("close", () => {
      if (s.socket === socket) end(s);
    });
    socket.on("message", (raw) => {
      if (active !== s || s.socket !== socket) return;
      try {
        const value = JSON.parse(raw.toString());
        if (value.type === "ready") {
          if (value.threadId !== s.thread) return end(s);
          s.ready = true;
          onReady?.();
        }
        if (
          value.type === "event" &&
          value.event?.params?.threadId &&
          value.event.params.threadId !== s.thread
        )
          return;
        if (["ready", "event", "result", "error"].includes(value.type))
          publish({ type: "output", stream: s.stream, value });
      } catch {
        end(s);
      }
    });
  }

  async function attach(m) {
    const saved = m.id === "saved:" + m.thread;
    if (!idOk(m.stream) || !idOk(m.thread) || (!saved && !idOk(m.id))) return;
    end();
    const s = { id: m.id, stream: m.stream, thread: m.thread, saved };
    active = s;
    try {
      const { panels } = await agents.state();
      if (disposed || active !== s) return;
      const live = panels.find(
        (p) => p.chat_id === s.thread && (saved || p.id === s.id),
      );
      if (!live && !saved) invalid();
      if (live) {
        s.saved = false;
        s.id = live.id;
        bind(s, await agents.open({ id: live.id, thread: s.thread }));
      } else bind(s, await agents.openSaved(s.thread));
    } catch {
      end(s);
    }
  }

  // Retain the editor and its draft while switching from a history reader to
  // the real PC panel. Never submit anything until that exact thread is ready.
  function promote(s, panel) {
    if (s.join) return s.join;
    s.join = (async () => {
      const live = panel ?? (await agents.resumePanel(s.thread));
      if (disposed || active !== s || live.chat_id !== s.thread) invalid();
      const socket = await agents.open({ id: live.id, thread: s.thread });
      if (disposed || active !== s) {
        socket.on("error", () => {});
        socket.close();
        invalid();
      }
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => end(s), 30_000);
        timer.unref?.();
        s.cancelJoin = () => {
          clearTimeout(timer);
          reject(
            new ControlError("Could not reconnect. Your draft is still here."),
          );
        };
        bind(s, socket, () => {
          clearTimeout(timer);
          s.cancelJoin = undefined;
          s.saved = false;
          s.id = live.id;
          resolve();
        });
      });
      void refresh();
    })().finally(() => {
      s.join = undefined;
    });
    return s.join;
  }

  async function input({ stream, value }) {
    const s = active;
    if (
      !s?.ready ||
      s.stream !== stream ||
      !value ||
      !Object.hasOwn(fields, value.type)
    )
      return;
    if (s.saved && value.type === "answer") return;
    if (value.type !== "answer" && !remember(value.token)) return;
    const body = keep(value, ["type", "token", ...fields[value.type]]);
    if (
      body.type === "send" &&
      ["on-request", "untrusted"].includes(value.approvalPolicy)
    )
      body.approvalPolicy = value.approvalPolicy;
    if (s.saved && value.type === "predict") {
      publish({
        type: "output",
        stream,
        value: { type: "result", token: value.token, action: "predict" },
      });
      return;
    }
    try {
      if (s.join) await s.join;
      else if (s.saved && !browsing.has(value.type)) await promote(s);
    } catch (error) {
      if (active === s)
        publish({
          type: "output",
          stream,
          value: {
            type: "result",
            token: value.token,
            action: value.type,
            error:
              error instanceof ControlError
                ? error.message
                : "Could not reopen this agent. Your draft is still here.",
          },
        });
      return;
    }
    if (active !== s || s.socket?.readyState !== 1) return;
    const raw = JSON.stringify(body);
    if (raw.length > 12 * 1024 * 1024) return end(s);
    if (raw.length <= 48_000) return s.socket.send(raw);
    for (let i = 0; i < raw.length; i += 48_000)
      s.socket.send(
        JSON.stringify({
          type: "packet",
          data: raw.slice(i, i + 48_000),
          last: i + 48_000 >= raw.length,
        }),
      );
  }
  async function request(m) {
    if (disposed || !m) return;
    if (m.type === "attach") return attach(m);
    if (m.type === "leave") {
      if (m.stream === active?.stream) end();
      return;
    }
    if (m.type === "input") return input(m);
    if (
      ![
        "state",
        "metadata",
        "command",
        "panelRelease",
        "drafts",
        "resumePanel",
      ].includes(m.type) ||
      !remember(m.id)
    )
      return;
    try {
      let result;
      if (m.type === "panelRelease") {
        result = (await agents.panelRelease?.(m)) ?? null;
      } else if (m.type === "resumePanel") {
        if (!idOk(m.thread) || active?.thread !== m.thread) invalid();
        result = await agents.resumePanel(m.thread);
        if (active?.saved && active.thread === m.thread)
          await promote(active, result);
      } else if (m.type === "drafts") {
        if (
          !idOk(m.thread) ||
          !(await agents.state()).panels.some((p) => p.chat_id === m.thread)
        )
          invalid();
        if (
          m.change !== undefined &&
          (!m.change ||
            !/^[a-f0-9]{64}$/.test(m.change.draftId) ||
            typeof m.change.dismiss !== "boolean")
        )
          invalid();
        if (disposed) return;
        result = await agents.drafts(
          m.thread,
          m.change && keep(m.change, ["draftId", "dismiss"]),
        );
      } else if (m.type === "state") {
        result = await agents.state({ previews: true });
        if (disposed) return;
        observe(result);
        // Local-only while a phone is actually in Agents. Send changes only.
        watch ??= setInterval(refresh, 2500);
        watch.unref?.();
      } else if (m.type === "metadata") {
        result = await agents.metadata();
      } else {
        const input = await action(agents, m.input);
        if (disposed) return;
        if (input.op === "editing" && input.active)
          edits.set(input.taskId, input);
        result = await agents.command(input);
        if (input.op === "editing" && !input.active) edits.delete(input.taskId);
      }
      publish({ type: "reply", id: m.id, result });
    } catch (e) {
      publish({
        type: "reply",
        id: m.id,
        error:
          e instanceof ControlError
            ? e.message
            : "Couldn’t confirm the change on the PC. Check the agent before retrying.",
      });
    }
  }
  return {
    request,
    close() {
      disposed = true;
      clearInterval(watch);
      end();
      // Never leave the desktop scheduler suspended after a network handoff.
      for (const input of edits.values())
        agents.command({ ...input, active: false }).catch(() => {});
      edits.clear();
    },
  };
}
