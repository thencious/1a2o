// Loaded before both editors and the offline shell. These keys identify existing user data.
window.WorkspaceRuntime = (() => {
  const storage = {
    tasks: {
      key: "still.tasks.v1",
      baseline: "zenro.tasks.saved-baseline",
      dirty: "open-inbox-zero.todo.dirty",
      revision: "open-inbox-zero.todo.revision",
    },
    notes: {
      key: "zenro.notes.v1",
      baseline: "zenro.notes.baseline",
      dirty: "zenro.notes.dirty",
      revision: "zenro.notes.revision",
    },
  };

  function connectFrame({ timeout, timeoutMessage, onNotice }) {
    const pending = new Map();
    window.addEventListener("message", (event) => {
      if (event.source !== parent || event.origin !== location.origin) return;
      const response = event.data;
      if (response?.channel === "inbox-todo-notice") {
        onNotice?.(response.message);
        return;
      }
      if (response?.channel !== "inbox-todo-result") return;
      const job = pending.get(response.id);
      if (!job) return;
      clearTimeout(job.timer);
      pending.delete(response.id);
      if (response.error) job.reject(new Error(response.error));
      else job.resolve(response.data);
    });

    return (type, input) =>
      new Promise((resolve, reject) => {
        const id = crypto.randomUUID();
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(timeoutMessage(type)));
        }, timeout(type));
        pending.set(id, { resolve, reject, timer });
        try {
          parent.postMessage(
            { channel: "inbox-todo", type, id, input },
            location.origin,
          );
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      });
  }

  function showStatus(workspace, text) {
    const element = document.getElementById("storage-status");
    if (element)
      element.textContent =
        window.Onea2oCloud?.displayStatus(workspace, text) || text;
  }

  function stampChangedItems(items, previousItems) {
    const previous = new Map(previousItems.map((item) => [item.id, item]));
    for (const item of items) {
      if (
        JSON.stringify({ ...item, updatedAt: undefined }) !==
        JSON.stringify({ ...previous.get(item.id), updatedAt: undefined })
      ) {
        item.updatedAt = Date.now();
      }
    }
  }

  return { storage, connectFrame, showStatus, stampChangedItems };
})();
