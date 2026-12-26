import { randomUUID } from "node:crypto";

export function publicPanels(panels, names) {
  return panels
    .filter((p) => p.id && p.chat_id)
    .map((p) => ({
      id: p.id,
      thread: p.chat_id,
      title: Array.from(names[p.chat_id] || p.chat_title || "Untitled agent")
        .slice(0, 200)
        .join(""),
    }));
}

const validId = (id) => typeof id === "string" && /^[a-f0-9-]{36}$/.test(id);
const clean = (text, limit = 120) =>
  typeof text === "string" ? text.slice(0, limit) : "";
const activities = new Map([
  ["commandExecution", "Running a command"],
  ["fileChange", "Editing files"],
  ["mcpToolCall", "Using a tool"],
  ["webSearch", "Searching the web"],
  ["plan", "Updating the plan"],
  ["imageGeneration", "Generating an image"],
]);

function visibleItem(item) {
  if (!item?.id) return;
  let text, role;
  if (item.type === "userMessage") {
    role = "user";
    text = (item.content || [])
      .map((part) =>
        part.type === "text"
          ? part.text
          : ["image", "localImage"].includes(part.type)
            ? "[Image]"
            : "",
      )
      .filter(Boolean)
      .join("\n");
  } else if (item.type === "agentMessage") {
    role = "assistant";
    text = item.text;
  }
  if (text && role)
    return { id: clean(item.id), role, text: clean(text, 64_000) };
}

// The shared desktop bridge is much more capable. This adapter only constructs
// the few messages needed by a phone. Never pass an input object through to it.
export function phoneChat({ agents, emit, seen = new Set() }) {
  let active,
    disposed = false,
    previousList = "";
  const publish = (body) => {
    if (!disposed) emit(body);
  };
  function closePanel() {
    const old = active;
    active = undefined;
    if (!old) return;
    clearTimeout(old.timeout);
    clearTimeout(old.stream);
    old.socket.close();
  }

  async function list(force) {
    const panels = await agents.list();
    const encoded = JSON.stringify(panels);
    if (force || encoded !== previousList) publish({ type: "panels", panels });
    previousList = encoded;
    if (
      active &&
      !panels.some(
        (p) => p.id === active.panel.id && p.thread === active.panel.thread,
      )
    ) {
      const thread = active.panel.thread;
      closePanel();
      publish({ type: "gone", thread });
    }
    return panels;
  }
  function failed() {
    const thread = active?.panel.thread;
    closePanel();
    publish({ type: "unavailable", thread });
  }
  function update(s, body) {
    if (active === s) publish({ ...body, thread: s.panel.thread });
  }
  function busy(s, turn, working, activity) {
    s.turn = turn;
    s.working = working;
    update(s, { type: "busy", working, canStop: !!turn, activity });
  }
  function flush(s) {
    clearTimeout(s.stream);
    s.stream = null;
    if (s.delta) update(s, s.delta);
    s.delta = null;
  }
  function item(s, entry) {
    const message = visibleItem(entry);
    if (message) update(s, { type: "item", message });
  }
  function history(s, turns, cursor, older) {
    s.cursor =
      typeof cursor === "string" && cursor !== s.cursor ? cursor : null;
    update(s, { type: "history", older });
    for (const turn of turns) {
      for (const entry of turn.items ?? []) item(s, entry);
    }
    update(s, { type: "loaded", more: !!s.cursor });
  }

  function incoming(s, m) {
    if (active !== s) return;
    if (m.type === "error") return failed();
    if (m.type === "ready") {
      if (m.threadId !== s.panel.thread) return failed();
      clearTimeout(s.timeout);
      const turns = m.turns ?? [];
      const last = turns.at(-1);
      const turn = last?.status === "inProgress" ? last.id : null;
      s.ready = true;
      update(s, {
        type: "ready",
        model: clean(m.model),
        effort: clean(m.effort, 24),
      });
      history(s, turns, m.cursor, false);
      busy(s, turn, !!turn || m.status?.type === "active");
    }
    if (!s.ready) return;
    if (m.type === "result") {
      if (m.action === "models" && s.catalogKey && m.token === s.catalogKey) {
        s.catalogKey = null;
        const models = (m.result?.data ?? [])
          .slice(0, 80)
          .filter((row) => row.model && !row.hidden)
          .map((row) => ({
            id: clean(row.model),
            name: clean(row.displayName || row.model),
            levels: (row.supportedReasoningEfforts ?? [])
              .map((level) => clean(level.reasoningEffort, 24))
              .filter(Boolean),
            defaultLevel: clean(row.defaultReasoningEffort, 24),
            defaultModel: row.isDefault === true,
          }));
        s.models = models;
        return update(s, { type: "models", models });
      }
      if (m.action === "older" && m.token === s.older) {
        s.older = null;
        if (m.error) return update(s, { type: "historyError" });
        return history(
          s,
          [...m.result.data].reverse(),
          m.result.nextCursor,
          true,
        );
      }
      if (!s.pending.delete(m.token)) return;
      if (m.error) return update(s, { type: "rejected", id: m.token });
      const turn = m.result?.turn;
      if (turn?.status === "inProgress" && turn.id !== s.completed)
        busy(s, turn.id, true);
      return update(s, { type: "accepted", id: m.token });
    }
    if (m.type !== "event") return;
    const { method, params: p = {}, id } = m.event;
    if (p.threadId && p.threadId !== s.panel.thread) return;
    if (method === "thread/name/updated" && p.threadId === s.panel.thread) {
      const title = clean(p.threadName, 400).trim();
      if (title) update(s, { type: "title", title });
      return;
    }
    if (
      method === "item/agentMessage/delta" &&
      p.itemId &&
      typeof p.delta === "string"
    ) {
      if (s.delta && (s.delta.id !== p.itemId || s.delta.text.length > 30_000))
        flush(s);
      s.delta ??= { type: "delta", id: clean(p.itemId), text: "" };
      s.delta.text += clean(p.delta, 32_000);
      s.stream ??= setTimeout(() => flush(s), 100);
      return;
    }
    flush(s);
    if (id != null) return update(s, { type: "attention", needed: true });
    if (method === "serverRequest/resolved")
      return update(s, { type: "attention", needed: false });
    if (method === "turn/started") {
      busy(s, p.turn.id, true);
      for (const entry of p.turn.items ?? []) item(s, entry);
    }
    if (method === "turn/completed") {
      for (const entry of p.turn.items ?? []) item(s, entry);
      s.completed = p.turn.id;
      if (!s.turn || s.turn === s.completed) busy(s, null, false);
      update(s, { type: "attention", needed: false });
      if (p.turn.status === "failed") update(s, { type: "failed" });
      if (p.turn.status === "interrupted") update(s, { type: "interrupted" });
    }
    if (method === "thread/status/changed") {
      if (p.status?.type === "idle") busy(s, null, false);
      if (p.status?.type === "active") busy(s, s.turn, true);
    }
    if (method === "item/started" || method === "item/completed") {
      const label = activities.get(p.item?.type);
      if (label && s.working)
        busy(s, s.turn, true, method === "item/started" ? label : undefined);
      item(s, p.item);
    }
  }

  async function request(m) {
    if (disposed || !m) return;
    if (m.type === "close") {
      closePanel();
      return;
    }
    if (m.type === "list" || m.type === "refresh") {
      if (m.type === "list" || active) await list(m.type === "list");
      return;
    }
    if (m.type === "open") {
      closePanel();
      const panel = (await list(false)).find(
        (p) => p.id === m.id && p.thread === m.thread,
      );
      if (!panel) return publish({ type: "gone", thread: clean(m.thread) });
      if (disposed) return;
      const socket = await agents.open(panel);
      socket.on("error", () => {
        if (active?.socket === socket) failed();
      });
      if (disposed) {
        socket.close();
        return;
      }
      const s = {
        panel,
        socket,
        pending: new Set(),
        timeout: setTimeout(failed, 30_000),
      };
      active = s;
      socket.on("close", () => {
        if (active === s) failed();
      });
      socket.on("message", (raw) => {
        if (active !== s) return;
        try {
          incoming(s, JSON.parse(raw.toString()));
        } catch {
          failed();
        }
      });
      return;
    }
    const s = active;
    if (!s?.ready || s.panel.thread !== m.thread) return;
    if (m.type === "models" && !s.catalogKey && !s.models) {
      s.catalogKey = randomUUID();
      s.socket.send(JSON.stringify({ type: "models", token: s.catalogKey }));
      return;
    }
    if (m.type === "older") {
      if (!s.cursor || s.older) return;
      s.older = randomUUID();
      s.socket.send(
        JSON.stringify({ type: "older", token: s.older, cursor: s.cursor }),
      );
      return;
    }
    if (!["send", "stop", "rename"].includes(m.type) || !validId(m.id)) return;
    if (seen.has(m.id)) return;
    const operation = m.type === "send" && s.turn ? "steer" : m.type;
    const name = typeof m.name === "string" ? m.name.trim() : "";
    const text = m.text;
    if (
      (operation === "rename" &&
        (!name || /[\r\n]/.test(name) || Array.from(name).length > 200)) ||
      (operation === "stop" && !s.turn) ||
      (m.type === "send" &&
        (typeof text !== "string" ||
          !text.trim() ||
          text.length > 32_000 ||
          (s.working && !s.turn))) ||
      s.pending.size >= 4
    ) {
      return update(s, { type: "rejected", id: m.id });
    }
    const turn = s.turn;
    await list(false);
    if (active !== s || disposed) return;
    if (operation !== "rename" && turn !== s.turn)
      return update(s, { type: "rejected", id: m.id });
    seen.add(m.id);
    if (seen.size > 1024) seen.delete(seen.values().next().value);
    s.pending.add(m.id);
    if (operation === "rename") {
      s.socket.send(JSON.stringify({ type: "rename", token: m.id, name }));
      return;
    }
    const choice =
      operation === "send" ? s.models?.find((model) => model.id === m.model) : null;
    s.socket.send(
      JSON.stringify({
        type: operation,
        token: m.id,
        ...(turn ? { turnId: turn } : {}),
        ...(operation === "stop" ? {} : { text }),
        ...(choice ? { model: choice.id } : {}),
        ...(choice?.levels.includes(m.effort) ? { effort: m.effort } : {}),
      }),
    );
  }
  return {
    async request(m) {
      try {
        await request(m);
      } catch {
        failed();
      }
    },
    close() {
      disposed = true;
      closePanel();
    },
  };
}
