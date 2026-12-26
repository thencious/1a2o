// Loaded before both editors and the offline shell. These keys identify existing user data.
window.WorkspaceRuntime = (() => {
  // Shared by embedded editors and the local, offline Android workspace.
  window.addEventListener("1a2o:back", (event) => {
    const frame = document.querySelector("iframe[data-workspace-editor]");
    if (
      frame?.contentDocument &&
      !frame.contentWindow.dispatchEvent(
        new Event("1a2o:back", { cancelable: true }),
      )
    ) {
      event.preventDefault();
      return;
    }
    const dialog = document.querySelector("dialog[open]");
    const popover = CSS.supports("selector(:popover-open)")
      ? document.querySelector(":popover-open")
      : null;
    const prompt = document.querySelector(
      "#time-prompt:not([hidden]) #dismiss-time",
    );
    const back = document.querySelector(".mobile-open [data-mobile-back]");
    if (popover) popover.hidePopover();
    else if (dialog) dialog.close();
    else if (prompt) prompt.click();
    else if (back) back.click();
    else return;
    event.preventDefault();
  });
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

  // Explicitly scope every refresh, including Tasks. A response for the
  // other editor must never advance this editor's baseline or revision.
  async function fetchSnapshot(workspace, signal) {
    const response = await fetch(
      `/api/user/todo/state?workspace=${workspace}`,
      {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      },
    );
    if (!response.ok) throw new Error(`Could not refresh ${workspace}.`);
    const state = await response.json();
    if (
      (state.workspace != null && state.workspace !== workspace) ||
      typeof state.revision !== "string" ||
      !Array.isArray(state.tasks)
    )
      throw new Error(`Invalid ${workspace} snapshot.`);
    return state;
  }

  // Older Android relays could reuse ?workspace=notes for an unscoped
  // Tasks refresh. Revisions are unique across collections except "initial".
  // Only discard identical notes and the default fields the task editor added.
  function repairMisroutedTasks() {
    const { tasks, notes } = storage;
    const revision = localStorage.getItem(tasks.revision);
    if (
      !revision ||
      revision === "initial" ||
      revision !== localStorage.getItem(notes.revision)
    )
      return;
    const saved = localStorage.getItem(tasks.baseline);
    if (!saved || saved !== localStorage.getItem(notes.baseline)) return;
    const originals = new Map(JSON.parse(saved).map((item) => [item.id, item]));
    const local = JSON.parse(localStorage.getItem(tasks.key) || "[]");
    const edited = local.filter((item) => {
      const note = originals.get(item.id);
      if (!note) return true;
      const additions = {
        priority: "important",
        estimatedSeconds: null,
        confirmedTitle: note.title,
        order: item.order,
        updatedAt: item.updatedAt,
      };
      const expected = { ...additions, ...note };
      return Object.keys({ ...item, ...note }).some(
        (key) =>
          key !== "updatedAt" &&
          JSON.stringify(item[key]) !== JSON.stringify(expected[key]),
      );
    });
    localStorage.setItem(tasks.key, JSON.stringify(edited));
    localStorage.setItem(tasks.baseline, "[]");
    // Force the normal refresh to merge any genuine edits with the host first.
    localStorage.setItem(tasks.revision, "refresh-required");
    if (edited.length) localStorage.setItem(tasks.dirty, "true");
    else localStorage.removeItem(tasks.dirty);
  }

  // A preload is a read-only copy from the host. Never reconcile or
  // publish edits from a background window, even during a cold start.
  function seedCleanCopy(workspace, snapshot) {
    if (snapshot.workspace != null && snapshot.workspace !== workspace)
      return false;
    if (workspace === "tasks") repairMisroutedTasks();
    const { key, baseline, revision, dirty } = storage[workspace];
    const local = localStorage.getItem(key);
    if (localStorage.getItem(dirty) === "true") return false;
    const saved = localStorage.getItem(baseline);
    if (local && local !== saved && !(local === "[]" && !saved)) return false;
    const next = JSON.stringify(snapshot.tasks);
    if (local !== next) localStorage.setItem(key, next);
    if (saved !== next) localStorage.setItem(baseline, next);
    localStorage.setItem(revision, snapshot.revision);
    return true;
  }

  // Markdown images are virtualized. Attach a separate action when each
  // image loads so clicking the image itself still edits its source line.
  function offerImagePreview(event) {
    const image = event.target;
    if (
      !(image instanceof HTMLImageElement) ||
      !image.matches(".cm-atomic-image > img") ||
      !image.naturalWidth ||
      image.parentElement.querySelector(".preview-markdown-image")
    )
      return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "preview-markdown-image";
    button.title = "Enlarge image";
    button.setAttribute("aria-label", button.title);
    button.innerHTML =
      '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/></svg>';
    button.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    button.onclick = () =>
      parent.postMessage(
        {
          channel: "inbox-todo",
          type: "preview-image",
          src: image.currentSrc,
          name: image.alt.trim() || "Image",
        },
        location.origin,
      );
    image.after(button);
  }

  function connectFrame({ timeout, timeoutMessage, onNotice }) {
    const pending = new Map();
    document.addEventListener("load", offerImagePreview, true);
    // The item listeners are installed by deferred scripts. Images in a
    // saved note can keep window.load pending long after the editor works.
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        document.documentElement.setAttribute("data-editor-ready", "");
        parent.postMessage(
          { channel: "inbox-todo", type: "editor-ready" },
          location.origin,
        );
      },
      { once: true },
    );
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

  // Keep the stored format lossless even if the rich editor bundle is unavailable.
  function plainEditor({ el, label, placeholder, sourceToggle }) {
    const frame = document.createElement("div");
    const toolbar = document.createElement("div");
    const input = document.createElement("textarea");
    frame.className = "workspace-markdown";
    toolbar.className = "editor-toolbar";
    input.className = "editor-plain";
    input.setAttribute("aria-label", label);
    input.placeholder = placeholder || "Title";
    sourceToggle.hidden = true;
    frame.append(toolbar, input);
    el.replaceChildren(frame);
    return {
      toolbar,
      on(event, listener) {
        if (event === "change") input.addEventListener("input", listener);
      },
      getMarkdown: () => input.value,
      setMarkdown(value) {
        input.value = value;
        input.setSelectionRange(0, 0);
      },
      focus: () => input.focus({ preventScroll: true }),
      getSelection: () => [input.selectionStart, input.selectionEnd],
      setSelection: (from, to) => input.setSelectionRange(from, to),
      moveCursorToStart: () => input.setSelectionRange(0, 0),
    };
  }

  function createEditor(options) {
    const { actions, sourceToggle } = options;
    const originalTitle = sourceToggle.title;
    let editor;
    try {
      editor = new window.WorkspaceMarkdownEditor(options);
      editor.toolbar.append(actions);
    } catch (error) {
      editor = plainEditor(options);
      editor.toolbar.append(actions);
      window.dispatchEvent(
        new CustomEvent("onea2o-editor-fallback", {
          detail: {
            message:
              error instanceof Error ? error.message : "Editor unavailable",
          },
        }),
      );
      return editor;
    }
    function setSourceMode(source) {
      editor.changeMode(source ? "markdown" : "wysiwyg");
      sourceToggle.setAttribute("aria-pressed", String(source));
      sourceToggle.title = source ? "Formatted editor" : originalTitle;
      sourceToggle.setAttribute(
        "aria-label",
        source ? "Formatted editor" : "Markdown",
      );
    }
    sourceToggle.addEventListener("click", () =>
      setSourceMode(!editor.isMarkdownMode()),
    );
    editor.resetMode = () => setSourceMode(false);
    return editor;
  }

  return {
    storage,
    fetchSnapshot,
    seedCleanCopy,
    connectFrame,
    showStatus,
    stampChangedItems,
    createEditor,
  };
})();
