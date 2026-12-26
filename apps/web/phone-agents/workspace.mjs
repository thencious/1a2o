import { connectPhone, pairPhone } from "../utils/agents/phone/client.mjs";
import { openInvite } from "../utils/agents/phone/protocol.mjs";
import { prepend, timeline } from "./timeline.mjs";

function blankChat() {
  return {
    panel: null,
    ready: false,
    items: [],
    older: false,
    more: false,
    busy: false,
    attention: false,
    canStop: false,
    models: [],
    model: "",
    effort: "",
    changed: false,
    activity: "",
    error: "",
    uncertain: false,
    pending: null,
    renaming: null,
  };
}

export function createWorkspace(initial, native, dial = connectPhone) {
  const subscribers = new Set();
  let state = {
    ...blankChat(),
    drafts: initial.drafts ?? {},
    panels: null,
    status: "connecting",
    search: "",
    storageError: false,
  };
  let connection,
    device = initial.device,
    staging = null,
    pairing,
    opening,
    waitForSend,
    waitForRename;
  let hidden = false,
    needsOpen = false;
  function set(next) {
    state = { ...state, ...next };
    for (const fn of subscribers) fn();
  }
  function request(data) {
    return connection?.request(data) ?? false;
  }
  function edit(text, thread = state.panel?.thread) {
    if (!thread) return;
    set({
      drafts: { ...state.drafts, [thread]: text },
      ...(state.uncertain ? { uncertain: false, error: "" } : {}),
    });
    native({ type: "draft", thread, text });
  }
  function updateTitle(title) {
    const panel = state.panel;
    if (!panel || !title) return;
    set({
      panel: { ...panel, title },
      panels: state.panels.map((p) =>
        p.thread === panel.thread ? { ...p, title } : p,
      ),
    });
  }
  // A title change can finish while a send is still awaiting confirmation.
  function finishRename(error = "") {
    clearTimeout(waitForRename);
    if (state.renaming) set({ renaming: null, ...(error ? { error } : {}) });
  }
  function rename(name) {
    if (!state.panel || !state.ready || state.renaming) return;
    const data = {
      type: "rename",
      thread: state.panel.thread,
      name,
      id: crypto.randomUUID(),
    };
    if (!request(data)) return disconnected();
    set({ renaming: data, error: state.uncertain ? state.error : "" });
    waitForRename = setTimeout(() => {
      finishRename("The PC did not confirm the rename.");
      request({ type: "list" });
    }, 15_000);
  }
  function back() {
    if (state.panel) {
      request({ type: "close" });
      clearTimeout(opening);
      clearTimeout(waitForSend);
      clearTimeout(waitForRename);
      needsOpen = false;
      staging = null;
      set(blankChat());
      request({ type: "list" });
    } else native({ type: "close" });
  }
  function open(panel) {
    if (!panel) return;
    if (state.panel?.thread !== panel.thread) set({ ...blankChat(), panel });
    clearTimeout(opening);
    staging = null;
    needsOpen = !request({ type: "open", id: panel.id, thread: panel.thread });
    if (!needsOpen) {
      set({ ready: false, error: state.uncertain ? state.error : "" });
      opening = setTimeout(
        () =>
          set({
            error:
              "This chat is taking longer than usual. Reconnect to try again.",
          }),
        32_000,
      );
    }
  }
  function disconnected() {
    clearTimeout(opening);
    clearTimeout(waitForSend);
    finishRename("The PC did not confirm the rename.");
    staging = null;
    needsOpen = !!state.panel;
    set({
      status: "offline",
      ready: false,
      older: false,
      pending: null,
      busy: false,
      canStop: false,
      uncertain: !!state.pending || state.uncertain,
      error: state.pending
        ? "Delivery uncertain. Check the conversation before retrying."
        : state.error,
    });
  }
  function receive(m) {
    if (m.thread && state.panel?.thread !== m.thread) return;
    switch (m.type) {
      case "connected":
        set({ status: "connected" });
        break;
      case "offline":
        disconnected();
        break;
      case "revoked":
        clearTimeout(opening);
        clearTimeout(waitForSend);
        clearTimeout(waitForRename);
        needsOpen = false;
        device = null;
        connection = null;
        staging = null;
        set({ ...blankChat(), panels: null, status: "revoked" });
        native({ type: "revoked" });
        break;
      case "panels": {
        set({ panels: m.panels, status: "connected" });
        if (!state.panel) break;
        const panel = m.panels.find(
          (p) => p.id === state.panel.id && p.thread === state.panel.thread,
        );
        if (!panel) {
          back();
          set({ error: "This panel was closed or changed on the PC." });
          break;
        }
        set({ panel });
        if (needsOpen) open(panel);
        break;
      }
      case "unavailable":
        clearTimeout(opening);
        finishRename("The PC did not confirm the rename.");
        if (state.panel) needsOpen = true;
        set({
          ready: false,
          status: "unavailable",
          uncertain: !!state.pending || state.uncertain,
          pending: null,
          error: state.pending
            ? "Check the last message before retrying."
            : state.error,
        });
        break;
      case "gone":
        back();
        set({ error: "This panel changed on the PC." });
        break;
      case "title":
        updateTitle(m.title);
        break;
      case "ready":
        set({
          model: state.changed ? state.model : m.model,
          effort: state.changed ? state.effort : m.effort,
          attention: false,
        });
        request({ type: "models", thread: state.panel.thread });
        break;
      case "models": {
        const selected =
          m.models.find((row) => row.id === state.model) ??
          m.models.find((row) => row.defaultModel);
        set({
          models: m.models,
          model: selected?.id || state.model,
          effort:
            selected && !selected.levels.includes(state.effort)
              ? selected.defaultLevel
              : state.effort,
        });
        break;
      }
      case "history":
        staging = [];
        break;
      case "historyError":
        set({
          older: false,
          more: false,
          error: "Could not load earlier messages. Reconnect to try again.",
        });
        break;
      case "loaded":
        clearTimeout(opening);
        set({
          ready: true,
          items: state.older
            ? prepend(staging ?? [], state.items)
            : (staging ?? []),
          more: m.more,
          older: false,
        });
        staging = null;
        break;
      case "item":
      case "delta":
        if (staging) staging = timeline(staging, m);
        else set({ items: timeline(state.items, m) });
        break;
      case "busy":
        set({ busy: m.working, canStop: m.canStop, activity: m.activity });
        break;
      case "attention":
        set({ attention: m.needed });
        break;
      case "failed":
        set({ error: "The turn failed. Check Codex on your PC." });
        break;
      case "interrupted":
        set({ error: "Stopped on PC." });
        break;
      case "rejected":
      case "accepted": {
        if (state.renaming && state.renaming.id === m.id) {
          if (m.type === "accepted") updateTitle(state.renaming.name);
          finishRename(
            m.type === "rejected" ? "Couldn’t rename the agent." : "",
          );
          break;
        }
        const pending = state.pending;
        if (!pending || m.id !== pending.id) break;
        clearTimeout(waitForSend);
        if (
          m.type === "accepted" &&
          pending.type === "send" &&
          state.drafts[pending.thread] === pending.text
        )
          edit("", pending.thread);
        set({
          pending: null,
          error:
            m.type === "rejected"
              ? "The PC did not accept that request. Check the chat and try again."
              : "",
        });
        break;
      }
    }
  }
  function connect() {
    if (!device || hidden) return;
    connection?.close();
    set({ status: "connecting" });
    connection = dial({ device, notify: receive });
  }
  function issue(type) {
    const { panel, ready, pending, busy, canStop, drafts } = state;
    if (!panel || !ready || pending || (busy && !canStop)) return;
    const text = drafts[panel.thread];
    if (type === "send" ? !text?.trim() : !canStop) return;
    const data = {
      type,
      thread: panel.thread,
      id: crypto.randomUUID(),
      ...(type === "send" ? { text } : {}),
      ...(type === "send" && !busy && state.changed
        ? { model: state.model, effort: state.effort }
        : {}),
    };
    if (!request(data)) {
      disconnected();
      return;
    }
    set({ pending: data, error: "", uncertain: false });
    waitForSend = setTimeout(() => {
      disconnected();
      connect();
    }, 25_000);
  }
  async function start() {
    if (initial.revoked) {
      set({ status: "revoked" });
      return;
    }
    if (initial.invite) {
      set({ status: "pairing" });
      try {
        const info = openInvite(initial.invite);
        device = await pairPhone(
          info,
          initial.name || "Android phone",
          (next) =>
            new Promise((resolve, reject) => {
              pairing = { resolve, reject };
              native({ type: "device", device: next });
            }),
        );
      } catch {
        set({ status: "invalid" });
        return;
      }
    }
    connect();
  }
  return {
    snapshot: () => state,
    subscribe(fn) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    start,
    edit,
    back,
    open,
    issue,
    rename,
    select(model, effort) {
      const row = state.models.find((m) => m.id === model);
      if (row && !state.busy)
        set({ model, effort: effort || row.defaultLevel, changed: true });
    },
    retry() {
      if (state.pending || state.renaming) disconnected();
      needsOpen = !!state.panel;
      connect();
    },
    search: (search) => set({ search }),
    earlier() {
      if (
        state.panel &&
        state.ready &&
        state.more &&
        !state.older &&
        request({ type: "older", thread: state.panel.thread })
      )
        set({ older: true });
    },
    refresh: () => request({ type: "list" }),
    hide(value) {
      if (hidden === value) return;
      hidden = value;
      if (!hidden) connect();
      else if (connection) {
        connection.close();
        disconnected();
      }
    },
    event(type) {
      if (type === "back") back();
      if (type === "saved") pairing?.resolve();
      if (type === "storageError") {
        pairing?.reject();
        set({ storageError: true });
      }
    },
    forget: () => native({ type: "forget" }),
    setup: () => native({ type: "setup" }),
  };
}
