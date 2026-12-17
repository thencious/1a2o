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

  return { storage, connectFrame, showStatus, stampChangedItems, createEditor };
})();
