(() => {
  if (window.InboxTodoHost?.offline) return;
  const bootstrap = JSON.parse(
    document.getElementById("inbox-todo-bootstrap").textContent,
  );
  const {
    key,
    revision: revisionKey,
    dirty: dirtyKey,
    baseline: baselineKey,
  } = window.WorkspaceRuntime.storage.notes;
  let revision = bootstrap.revision,
    baseline = structuredClone(bootstrap.tasks),
    pending = null,
    busy = false,
    conflict = false,
    refreshBusy = false,
    timer;
  try {
    if (!window.WorkspaceRuntime.seedCleanCopy("notes", bootstrap)) {
      const local = localStorage.getItem(key);
      revision = localStorage.getItem(revisionKey) || revision;
      baseline = JSON.parse(
        localStorage.getItem(baselineKey) || JSON.stringify(baseline),
      );
      if (local && localStorage.getItem(dirtyKey) === "true")
        pending = JSON.parse(local);
    }
  } catch {}
  const call = window.WorkspaceRuntime.connectFrame({
    onNotice: ({ control, taskId }) => {
      if (control !== "open") return;
      window.dispatchEvent(
        new CustomEvent("onea2o-open-note", { detail: taskId }),
      );
      if (document.documentElement.dataset.editorItem !== taskId) refresh();
    },
    timeout: (type) => (type === "analyze" ? 270_000 : 180_000),
    timeoutMessage: () =>
      "Request timed out. Your note is saved on this device.",
  });
  const channel =
    typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel("zenro-note-task-transfer")
      : null;
  const status = (text) => window.WorkspaceRuntime.showStatus("notes", text);
  async function refresh() {
    if (busy) {
      setTimeout(refresh, 800);
      return;
    }
    if (refreshBusy) return;
    refreshBusy = true;
    const requestedRevision = revision;
    try {
      const state = await window.WorkspaceRuntime.fetchSnapshot("notes");
      if (state.revision === revision) return;
      const { mergeWorkspaceItems } = await import("./workspace-data.mjs");
      // A save may finish while this GET is in flight. Its older response
      // cannot be reconciled against the newer acknowledgement baseline.
      if (busy || revision !== requestedRevision) {
        setTimeout(refresh, 800);
        return;
      }
      const local = JSON.parse(localStorage.getItem(key) || "null") ?? baseline,
        merged = mergeWorkspaceItems(baseline, local, state.tasks);
      const serialized = JSON.stringify(merged);
      const changed = serialized !== JSON.stringify(pending ?? baseline);
      revision = state.revision;
      baseline = structuredClone(state.tasks);
      conflict = false;
      const remote = JSON.stringify(baseline);
      localStorage.setItem(baselineKey, remote);
      localStorage.setItem(revisionKey, revision);
      localStorage.setItem(key, serialized);
      if (changed) {
        window.dispatchEvent(
          new CustomEvent("zenro-notes-merge", { detail: merged }),
        );
      }
      pending = serialized !== remote ? structuredClone(merged) : null;
      if (pending) await flush();
      else {
        localStorage.removeItem(dirtyKey);
        status("Saved");
      }
    } catch (error) {
      conflict = true;
      status(error.message);
    } finally {
      refreshBusy = false;
    }
  }
  async function flush() {
    clearTimeout(timer);
    timer = null;
    if (busy || !pending || conflict) return;
    // Editor objects keep changing while the request waits for a response.
    // Only the detached document actually sent can become the saved baseline.
    const tasks = structuredClone(pending);
    pending = null;
    busy = true;
    try {
      const result = await call("save", { revision, tasks });
      revision = result.revision;
      baseline = tasks;
      localStorage.setItem(baselineKey, JSON.stringify(baseline));
      localStorage.setItem(revisionKey, revision);
      if (!pending) {
        localStorage.removeItem(dirtyKey);
        status("Saved");
      }
    } catch (error) {
      pending = pending || tasks;
      status(`Saved on this device · ${error.message}`);
      if (error.message.includes("changed in another window"))
        setTimeout(refresh, 0);
      else timer = setTimeout(flush, 15_000);
    } finally {
      busy = false;
      if (pending && !timer && !conflict) timer = setTimeout(flush, 750);
    }
  }
  window.InboxTodoHost = {
    initial: () =>
      JSON.parse(localStorage.getItem(key) || JSON.stringify(bootstrap.tasks)),
    save(tasks) {
      localStorage.setItem(key, JSON.stringify(tasks));
      window.Onea2oCloud?.changed("notes");
      localStorage.setItem(dirtyKey, "true");
      pending = structuredClone(tasks);
      clearTimeout(timer);
      timer = setTimeout(flush, 500);
    },
    aiEnabled: () => bootstrap.aiAvailable,
    policy: () => bootstrap.preferences?.policy || { estimateWork: true },
    setAI() {},
    async analyze(request) {
      const result = await call("analyze", { request });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { "Content-Type": "application/json" },
      });
    },
    async addTask(note, task) {
      const result = await call("note-to-task", { noteId: note.id, task });
      channel?.postMessage({ workspace: "tasks" });
      return result;
    },
    async calendar(taskId) {
      return call("calendar", { taskId });
    },
    flush,
  };
  if (channel)
    channel.onmessage = (event) => {
      if (event.data?.workspace === "notes") refresh();
    };
  window.addEventListener("onea2o-cloud-merge", (event) => {
    if (event.detail.workspace !== "notes") return;
    pending = structuredClone(event.detail.items);
    localStorage.setItem(dirtyKey, "true");
    window.dispatchEvent(
      new CustomEvent("zenro-notes-merge", { detail: event.detail.items }),
    );
    flush();
  });
  window.addEventListener("focus", refresh);
  setTimeout(async () => {
    await refresh();
    if (pending) flush();
  }, 0);
  window.addEventListener("onea2o-host-revision", (event) => {
    if (
      event.detail.workspace === "notes" &&
      event.detail.revision !== revision
    )
      refresh();
  });
  setInterval(() => {
    if (!window.Onea2oCloud?.hostLive?.()) refresh();
  }, 15_000);
  window.addEventListener("online", () => {
    refresh();
    flush();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
    else refresh();
  });
})();
