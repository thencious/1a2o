(() => {
  const $ = (id) => document.getElementById(id);
  const { key } = window.WorkspaceRuntime.storage.tasks;
  const checkIcon = '<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg>';
  const _circleIcon =
    '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/></svg>';
  const chevronIcon =
    '<svg class="task-chevron" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg>';
  const escapeHtml = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const now = Date.now();
  const starter = [
    {
      id: "welcome",
      title: "Plan the week ahead",
      notes:
        "## Make room for what matters\n\nA fresh week, a little intention.\n\n### The essentials\n\n- Pick **three things** to focus on\n- Leave some breathing room\n- Make time for something you enjoy\n\n### A note to yourself\n\nYou don’t have to do it all today. Just start with the next small thing.\n\n> Progress over perfection.",
      createdAt: now,
    },
    {
      id: "focus",
      title: "Make time for focused work",
      notes: "Find a quiet hour. Close a few tabs. Begin.",
      createdAt: now - 1000,
    },
    {
      id: "thought",
      title: "Capture a loose thought",
      notes:
        "An idea doesn’t need to be finished to be worth keeping.\n\nWrite yours here…",
      createdAt: now - 2000,
    },
    {
      id: "read",
      title: "Read something inspiring",
      notes: "A chapter, an article, a few good words.",
      createdAt: now - 3000,
    },
    {
      id: "break",
      title: "Take a proper break",
      notes: "Step outside. Stretch. Come back with fresh eyes.",
      createdAt: now - 4000,
    },
    {
      id: "space",
      title: "Set up your space",
      notes: "A clear desk, a fresh start.",
      createdAt: now - 5000,
      completedAt: now - 60_000,
    },
    {
      id: "small",
      title: "Start small",
      notes: "You’re already on your way.",
      createdAt: now - 6000,
      completedAt: now - 120_000,
    },
  ];
  let tasks,
    storageOk = true;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) tasks = window.InboxTodoHost ? [] : starter;
    else {
      const data = JSON.parse(raw);
      if (
        !Array.isArray(data) ||
        !data.every(
          (t) =>
            t &&
            typeof t.id === "string" &&
            typeof t.title === "string" &&
            typeof t.notes === "string" &&
            Number.isFinite(t.createdAt) &&
            (t.completedAt == null || Number.isFinite(t.completedAt)),
        ) ||
        new Set(data.map((t) => t.id)).size !== data.length
      )
        throw new Error("Invalid saved tasks");
      tasks = data;
    }
  } catch {
    tasks = [];
    storageOk = false;
  }
  // Migrate existing lists once; manual order is independent of creation/completion dates.
  for (const done of [false, true])
    tasks
      .filter((t) => !!t.completedAt === done)
      .sort((a, b) =>
        done ? b.completedAt - a.completedAt : b.createdAt - a.createdAt,
      )
      .forEach((t, i) => {
        if (!Number.isFinite(t.order)) t.order = i;
      });
  for (const task of tasks) {
    if (!["urgent", "important", "unimportant"].includes(task.priority))
      task.priority = "important";
    if (task.deadline && !Number.isFinite(task.deadline.at))
      task.deadline = null;
    if (
      task.deadline?.kind === "calendar" &&
      task.deadline.local &&
      task.deadline.expression !== "Linked calendar event"
    ) {
      const date = StillDeadlines.localDate(task.deadline.local);
      if (date) task.deadline.at = date.getTime();
    }
    if (!Number.isFinite(task.estimatedSeconds) || task.estimatedSeconds < 60)
      task.estimatedSeconds = null;
  }
  function effectivePriority(task) {
    if (task.completedAt) return "completed";
    if (task.priority === "urgent") return "urgent";
    const urgent = window.InboxTodoHost?.signals?.().some(
      (signal) =>
        signal.kind === "urgent" &&
        signal.taskId === task.id &&
        signal.due === (task.deadline?.at ?? null) &&
        (signal.estimate === undefined ||
          signal.estimate === (Number(task.estimatedSeconds) || 0)),
    );
    if (urgent) return "urgent";
    return task.priority;
  }
  const sectionLabels = {
    urgent: "Urgent",
    important: "Important",
    unimportant: "Unimportant",
    completed: "Completed",
  };
  const sections = Object.keys(sectionLabels);
  function compareTasks(a, b) {
    return (
      sections.indexOf(effectivePriority(a)) -
        sections.indexOf(effectivePriority(b)) ||
      a.order - b.order ||
      (b.completedAt || 0) - (a.completedAt || 0)
    );
  }
  const mobile = matchMedia(
    "(max-width: 720px), (pointer: coarse) and (max-width: 1023px) and (max-height: 520px)",
  );
  const firstTask = mobile.matches ? null : [...tasks].sort(compareTasks)[0];
  let selected = firstTask?.id || null;
  for (const task of tasks) {
    if (typeof task.confirmedTitle !== "string")
      task.confirmedTitle = task.title;
    if (task.aiState === "pending") {
      task.aiState = "error";
      task.aiError =
        "Previous AI request was interrupted. Click Update task to try again.";
    }
  }
  let filter = "active",
    query = "",
    loadingEditor = false,
    groupSignature = "",
    renderingRows = false,
    rowDeadlineEdit = null;
  const deletionHistory = [],
    redoDeletionHistory = [];
  const newTaskDrafts = { important: "", unimportant: "" };
  const editor = window.WorkspaceRuntime.createEditor({
    el: $("editor-mount"),
    actions: $("task-editor-actions"),
    sourceToggle: $("source-toggle"),
    placeholder: "Add task notes…",
    label: "Notes",
  });
  editor.on("change", () => {
    if (loadingEditor) return;
    const task = current();
    if (!task) return;
    const hadContext = !!task.notes?.trim();
    task.notes = editor.getMarkdown();
    if (hadContext !== !!task.notes.trim()) updateAIButton();
    save();
    updateWordCount();
    updateRow(task);
  });
  function current() {
    return tasks.find((t) => t.id === selected);
  }
  function save() {
    try {
      if (!storageOk) throw new Error("Storage unavailable");
      if (window.StillCloud) StillCloud.save(tasks);
      window.InboxTodoHost?.save(tasks);
      localStorage.setItem(key, JSON.stringify(tasks));
      $("storage-status").innerHTML = "<span></span>Saved on this device";
    } catch {
      storageOk = false;
      $("storage-status").textContent =
        "Not saved · browser storage unavailable";
    }
  }
  function taskViews() {
    const views = { active: [], completed: [] };
    for (const task of tasks) {
      if (query && !`${task.title} ${task.notes}`.toLowerCase().includes(query))
        continue;
      views[task.completedAt ? "completed" : "active"].push(task);
    }
    return views;
  }
  function visible(views = taskViews()) {
    return views[filter].sort(compareTasks);
  }
  function topOrder(done, exclude) {
    return (
      Math.min(
        0,
        ...tasks
          .filter((t) => t.id !== exclude && !!t.completedAt === done)
          .map((t) => t.order),
      ) - 1
    );
  }
  function rowMarkup(task) {
    const id = escapeHtml(task.id);
    return `<div class="task-row${task.completedAt ? " completed" : ""}${task.priority === "unimportant" || task.urgentBasePriority === "unimportant" ? " low-importance" : ""}${task.id === selected ? " selected" : ""}" draggable="true" data-task-id="${id}" title="Click to edit · drag to reorder"><button class="drag-handle" data-drag="${id}" aria-label="${escapeHtml(`Reorder ${task.title}`)}" title="Drag to reorder · ↑/↓ to move selected task"><svg viewBox="0 0 12 18"><path d="M4 3h.1M8 3h.1M4 9h.1M8 9h.1M4 15h.1M8 15h.1" stroke-width="2.5"/></svg></button><button class="task-check" data-check="${id}" role="checkbox" aria-checked="${!!task.completedAt}" aria-label="${escapeHtml((task.completedAt ? "Reopen " : "Complete ") + task.title)}">${task.completedAt ? checkIcon : ""}</button><div class="task-open"><span class="task-copy"><button class="task-title" data-open="${id}" aria-expanded="${task.id === selected}" aria-controls="detail-pane" aria-keyshortcuts="ArrowUp ArrowDown Delete">${escapeHtml(task.title)}</button><input class="row-title-input" data-row-title="${id}" aria-label="Task title in list" value="${escapeHtml(task.title)}" maxlength="250" enterkeyhint="done" autocomplete="off" hidden></span>${rowDeadlineMarkup(task)}${chevronIcon}</div></div>`;
  }
  function rowDeadlineMarkup(task) {
    const id = escapeHtml(task.id),
      button = (part) =>
        `<button type="button" class="due-part due-${part}" data-due-part="${part}" data-due-task="${id}" aria-label="Edit deadline ${part}"></button>`;
    return `<div class="row-deadline" data-row-deadline="${id}"><div class="row-deadline-parts"><span class="due-label">Due</span>${button("date")}<span class="row-clock-parts">${button("hour")}<span class="time-separator">:</span>${button("minute")}</span></div><time class="task-countdown" data-countdown="${id}"${!task.deadline ? " hidden" : ""}></time></div>`;
  }
  function updateRow(task) {
    if (task.id === selected) $("detail-title").title = task.title;
    const wrap = [...document.querySelectorAll(".task-wrap")].find(
      (w) => w.dataset.id === task.id,
    );
    if (wrap) {
      wrap.querySelector(".task-title").textContent = task.title;
      const input = wrap.querySelector(".row-title-input");
      if (input.value !== task.title) input.value = task.title;
      wrap
        .querySelector(".task-check")
        .setAttribute(
          "aria-label",
          (task.completedAt ? "Reopen " : "Complete ") + task.title,
        );
      wrap
        .querySelector(".drag-handle")
        .setAttribute("aria-label", `Reorder ${task.title}`);
    }
  }
  function renderList() {
    // Each section scrolls independently. A background change to one task
    // must not jump the other sections back to the beginning.
    const positions = new Map();
    for (const section of $("task-list").querySelectorAll("[data-priority]")) {
      const top = section.querySelector(".priority-tasks")?.scrollTop;
      if (top) positions.set(section.dataset.priority, top);
    }
    // Keep the one editor instance alive while task rows are rebuilt.
    const focusedEditor = $("editor-mount").contains(document.activeElement),
      selection = focusedEditor ? editor.getSelection() : null;
    const focusedRow = document.activeElement?.matches("[data-row-title]")
      ? {
          id: document.activeElement.dataset.rowTitle,
          start: document.activeElement.selectionStart,
          end: document.activeElement.selectionEnd,
        }
      : null;
    const focusedNew = document.activeElement?.matches("[data-new-priority]")
      ? {
          priority: document.activeElement.dataset.newPriority,
          start: document.activeElement.selectionStart,
          end: document.activeElement.selectionEnd,
        }
      : null;
    const focusedDeadline = document.activeElement?.matches("[data-due-edit]")
      ? {
          id: document.activeElement.dataset.dueTask,
          part: document.activeElement.dataset.dueEdit,
          value: document.activeElement.value,
        }
      : null;
    if (focusedNew)
      newTaskDrafts[focusedNew.priority] = document.activeElement.value;
    renderingRows = true;
    const views = taskViews();
    const list = visible(views);
    if (selected && !list.some((t) => t.id === selected)) selected = null;
    $("task-list").dataset.filter = filter;
    $("task-list").innerHTML = sections
      .map((priority) => {
        const items = list.filter((t) => effectivePriority(t) === priority);
        if (
          (priority === "urgent" || priority === "completed") &&
          !items.length
        )
          return "";
        if (filter === "completed" && priority !== "completed") return "";
        const addForm =
          priority === "important" || priority === "unimportant"
            ? `<form class="section-add-form" data-task-form="${priority}" autocomplete="off"><span class="add-plus">+</span><input class="section-new-task" data-new-priority="${priority}" maxlength="250" enterkeyhint="done" value="${escapeHtml(newTaskDrafts[priority])}" placeholder="Add a task…" aria-label="New ${priority} task"><button type="submit" class="add-key" aria-label="Confirm ${priority} task" title="Confirm task (Enter)">↵</button></form>`
            : "";
        return `<section class="priority-section priority-${priority}" data-priority="${priority}" aria-label="${sectionLabels[priority]} tasks"><div class="priority-heading"><span>${sectionLabels[priority]} <span class="section-count">${items.length}</span></span>${addForm}</div><div class="priority-tasks">${items.map((task) => `<div class="task-wrap" data-id="${escapeHtml(task.id)}">${rowMarkup(task)}</div>`).join("") || `<div class="list-empty">${query ? "No matching tasks." : "No tasks."}</div>`}</div></section>`;
      })
      .join("");
    if (!list.length && filter === "completed")
      $("task-list").innerHTML =
        '<div class="list-empty">No completed tasks.</div>';
    document.querySelectorAll(".filter").forEach((b) => {
      const view = b.dataset.filter;
      b.setAttribute("aria-pressed", String(view === filter));
      $(`${view}-count`).textContent = views[view].length;
    });
    positionDetail();
    refreshDeadlineRows();
    for (const [priority, top] of positions) {
      const rows = $("task-list").querySelector(
        `[data-priority="${priority}"] .priority-tasks`,
      );
      if (rows) rows.scrollTop = top;
    }
    groupSignature = tasks
      .map((t) => `${t.id}:${effectivePriority(t)}`)
      .join("|");
    if (focusedEditor && selected) {
      editor.focus();
      if (selection) editor.setSelection(...selection);
    }
    if (focusedRow && focusedRow.id === selected)
      focusRowEditor(focusedRow.id, focusedRow.start, focusedRow.end);
    if (focusedNew) {
      const input = document.querySelector(
        `[data-new-priority="${focusedNew.priority}"]`,
      );
      if (input) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(focusedNew.start, focusedNew.end);
      }
    }
    if (focusedDeadline && tasks.some((t) => t.id === focusedDeadline.id))
      renderRowDeadlineInput(
        focusedDeadline.id,
        focusedDeadline.part,
        focusedDeadline.value,
      );
    renderingRows = false;
  }
  function positionDetail(
    show = $("detail-pane").classList.contains("mobile-open"),
  ) {
    const open = mobile.matches && show && !!current();
    $("detail-pane").classList.toggle("mobile-open", open);
    $("task-list").closest(".task-pane").inert = open;
    for (const dialog of document.querySelectorAll(".timing-dialog[open]"))
      if (dialog.dataset.task !== selected) dialog.close();
  }
  $("back-to-tasks").addEventListener("click", () => {
    const id = selected;
    closeDetail();
    focusTask(id);
  });
  let requestedTask = null;
  window.addEventListener("onea2o-task-timing", ({ detail }) => {
    requestedTask = null;
    if (
      detail.control === "create" &&
      !tasks.some((task) => task.id === detail.taskId)
    ) {
      createTask("important", detail.title, false, detail.taskId);
      positionDetail(true);
      return;
    }
    requestedTask = detail;
    revealRequestedTask();
  });
  function revealRequestedTask() {
    if (!requestedTask) return false;
    const task = tasks.find((item) => item.id === requestedTask.taskId);
    if (!task) return false;
    const { control } = requestedTask;
    requestedTask = null;
    const changed =
      selected !== task.id ||
      document.documentElement.dataset.editorItem !== task.id;
    selected = task.id;
    if (!visible().includes(task)) {
      filter = task.completedAt ? "completed" : "active";
      query = "";
      $("search").value = "";
    }
    renderList();
    if (changed) showTask();
    positionDetail(true);
    if (control === "timing") openDeadlinePicker();
    else
      document
        .querySelector(`[data-task-id="${CSS.escape(selected)}"]`)
        ?.scrollIntoView({ block: "nearest" });
    return true;
  }
  function showTask() {
    const task = current();
    document.documentElement.dataset.editorItem = task?.id ?? "";
    $("detail-content").hidden = !task;
    $("detail-empty").hidden = !!task;
    if (!task) return;
    $("detail-title").value = task.title;
    $("detail-title").title = task.title;
    updateTaskMeta();
    updateAIButton();
    $("detail-status").checked = !!task.completedAt;
    $("detail-status").setAttribute(
      "aria-label",
      task.completedAt ? "Reopen task" : "Complete task",
    );
    loadingEditor = true;
    editor.resetMode?.();
    editor.setMarkdown(task.notes);
    loadingEditor = false;
    updateWordCount();
  }
  function toggleComplete(id) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    task.completedAt = task.completedAt
      ? null
      : Math.max(Date.now(), ...tasks.map((t) => (t.completedAt || 0) + 1));
    task.order = topOrder(!!task.completedAt, task.id);
    save();
    renderList();
    if (selected === id) {
      $("detail-status").checked = !!task.completedAt;
      $("detail-status").setAttribute(
        "aria-label",
        task.completedAt ? "Reopen task" : "Complete task",
      );
      updateTaskMeta();
      updateAIButton();
    } else if (!selected) showTask();
    StillAlerts.sync(tasks, save);
  }
  function closeDetail() {
    selected = null;
    renderList();
    showTask();
  }
  function focusTask(id, handle = false) {
    const wrap = [...document.querySelectorAll(".task-wrap")].find(
      (w) => w.dataset.id === id,
    );
    wrap
      ?.querySelector(handle ? ".drag-handle" : ".task-title")
      .focus({ preventScroll: true });
  }
  function focusRowEditor(id, start, end) {
    const input = [...document.querySelectorAll("[data-row-title]")].find(
      (el) => el.dataset.rowTitle === id,
    );
    if (!input) return;
    input.closest(".task-row").classList.add("editing-title");
    input.hidden = false;
    input.previousElementSibling.hidden = true;
    input.focus({ preventScroll: true });
    const length = input.value.length;
    input.setSelectionRange(start ?? length, end ?? start ?? length);
    if (start == null) input.scrollLeft = input.scrollWidth;
  }
  function startTitleEdit(id) {
    if (!tasks.some((t) => t.id === id)) return;
    if (selected !== id) {
      document.activeElement?.blur();
      selected = id;
      renderList();
      showTask();
    }
    if (mobile.matches) positionDetail(true);
    else focusRowEditor(id);
  }
  function finishRowEdit(id, focus = false) {
    const input = [...document.querySelectorAll("[data-row-title]")].find(
      (el) => el.dataset.rowTitle === id,
    );
    if (!input) return;
    input.hidden = true;
    input.previousElementSibling.hidden = false;
    input.closest(".task-row").classList.remove("editing-title");
    if (focus) focusTask(id);
  }
  function moveTask(id, targetId, after) {
    const task = tasks.find((t) => t.id === id),
      target = tasks.find((t) => t.id === targetId);
    if (
      !task ||
      !target ||
      task === target ||
      !!task.completedAt !== !!target.completedAt
    )
      return false;
    const section = effectivePriority(target);
    if (!task.completedAt && effectivePriority(task) !== section)
      assignPriority(task, section);
    const group = tasks
      .filter((t) => effectivePriority(t) === section && t.id !== id)
      .sort(compareTasks);
    group.splice(
      group.findIndex((t) => t.id === targetId) + (after ? 1 : 0),
      0,
      task,
    );
    group.forEach((t, i) => (t.order = i));
    const changedSelection = selected !== id;
    selected = id;
    save();
    renderList();
    if (changedSelection) showTask();
    else updateTaskMeta();
    focusTask(id);
    return true;
  }
  // Native row dragging on desktop, pointer handles for mouse, touch, and pen.
  let dragId = null,
    drop = null,
    pointerDrag = null,
    suppressHandleClick = false;
  function clearDrop() {
    document
      .querySelectorAll(".drop-before,.drop-after,.drop-zone")
      .forEach((el) =>
        el.classList.remove("drop-before", "drop-after", "drop-zone"),
      );
    drop = null;
  }
  function markDrop(row, y, section) {
    clearDrop();
    const from = tasks.find((t) => t.id === dragId),
      target = tasks.find((t) => t.id === row?.dataset.taskId);
    if (
      from &&
      !row &&
      section?.dataset.priority &&
      section.dataset.priority !== "completed"
    ) {
      section.classList.add("drop-zone");
      drop = { priority: section.dataset.priority };
      return true;
    }
    if (
      !from ||
      !target ||
      from.id === target.id ||
      !!from.completedAt !== !!target.completedAt
    )
      return false;
    const rect = row.getBoundingClientRect(),
      after = y > rect.top + rect.height / 2;
    row.classList.add(after ? "drop-after" : "drop-before");
    drop = { id: target.id, after };
    return true;
  }
  function endDrag(commit) {
    const id = dragId,
      destination = drop;
    if (pointerDrag?.holdTimer) clearTimeout(pointerDrag.holdTimer);
    clearDrop();
    document
      .querySelectorAll(".dragging")
      .forEach((el) => el.classList.remove("dragging"));
    document.body.classList.remove("is-dragging");
    dragId = null;
    pointerDrag = null;
    if (commit && destination) {
      if (destination.priority) moveIntoPriority(id, destination.priority);
      else moveTask(id, destination.id, destination.after);
    }
  }
  $("task-list").addEventListener("dragstart", (e) => {
    const row = e.target.closest(".task-row");
    if (
      !row ||
      pointerDrag ||
      e.target.closest(
        'input,textarea,[contenteditable="true"],.detail-pane,.row-deadline',
      )
    ) {
      e.preventDefault();
      return;
    }
    dragId = row.dataset.taskId;
    row.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragId);
  });
  $("task-list").addEventListener("dragover", (e) => {
    if (
      dragId &&
      markDrop(
        e.target.closest(".task-row"),
        e.clientY,
        e.target.closest(".priority-section"),
      )
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    }
  });
  $("task-list").addEventListener("drop", (e) => {
    if (!dragId) return;
    e.preventDefault();
    endDrag(true);
  });
  $("task-list").addEventListener("dragend", () => endDrag(false));
  $("task-list").addEventListener("pointerdown", (e) => {
    const row = e.target.closest(".task-row"),
      handle = e.target.closest("[data-drag]");
    if (
      !row ||
      e.target.closest("input,[data-check],.detail-pane,.row-deadline") ||
      e.button !== 0 ||
      e.isPrimary === false
    )
      return;
    const touch = e.pointerType === "touch" && !handle;
    if (!touch) e.preventDefault();
    pointerDrag = {
      id: row.dataset.taskId,
      x: e.clientX,
      y: e.clientY,
      pointerId: e.pointerId,
      target: handle || row,
      handle: !!handle,
      touch,
      active: false,
    };
    const p = pointerDrag;
    p.target.setPointerCapture?.(e.pointerId);
    if (touch)
      p.holdTimer = setTimeout(() => {
        if (pointerDrag === p) {
          p.active = true;
          dragId = p.id;
          row.classList.add("dragging");
          document.body.classList.add("is-dragging");
        }
      }, 350);
  });
  document.addEventListener(
    "pointermove",
    (e) => {
      const p = pointerDrag;
      if (!p || e.pointerId !== p.pointerId) return;
      const distance = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      if (p.touch && !p.active) {
        if (distance > 8) endDrag(false);
        return;
      }
      if (!p.active && distance < 5) return;
      e.preventDefault();
      if (!p.active) {
        p.active = true;
        dragId = p.id;
        p.target.closest(".task-row").classList.add("dragging");
        document.body.classList.add("is-dragging");
      }
      const under = document.elementFromPoint(e.clientX, e.clientY);
      markDrop(
        under?.closest(".task-row"),
        e.clientY,
        under?.closest(".priority-section"),
      );
      const pane =
          under?.closest(".priority-tasks") ||
          p.target.closest(".priority-tasks"),
        rect = pane?.getBoundingClientRect();
      if (!mobile.matches && pane && rect) {
        if (e.clientY < rect.top + 40) pane.scrollTop -= 12;
        else if (e.clientY > rect.bottom - 40) pane.scrollTop += 12;
      } else {
        if (e.clientY < 40) window.scrollBy(0, -12);
        else if (e.clientY > window.innerHeight - 40) window.scrollBy(0, 12);
      }
    },
    { passive: false },
  );
  document.addEventListener("pointerup", (e) => {
    const p = pointerDrag;
    if (!p || e.pointerId !== p.pointerId) return;
    if (p.holdTimer) clearTimeout(p.holdTimer);
    p.target.releasePointerCapture?.(p.pointerId);
    suppressHandleClick = true;
    setTimeout(() => (suppressHandleClick = false), 0);
    if (p.active) endDrag(true);
    else {
      pointerDrag = null;
      if (p.handle) {
        if (selected !== p.id) {
          selected = p.id;
          renderList();
          showTask();
        }
        focusTask(p.id, true);
      } else startTitleEdit(p.id);
    }
  });
  document.addEventListener(
    "touchmove",
    (e) => {
      if (pointerDrag?.active) e.preventDefault();
    },
    { passive: false },
  );
  $("task-list").addEventListener("contextmenu", (e) => {
    if (pointerDrag?.active) e.preventDefault();
  });
  document.addEventListener("pointercancel", () => endDrag(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && dragId) {
      endDrag(false);
      e.preventDefault();
    }
  });
  function updateWordCount() {
    const count = (current()?.notes.trim().match(/\S+/g) || []).length;
    $("word-count").textContent = `${count} ${count === 1 ? "word" : "words"}`;
  }
  $("task-list").addEventListener("click", (e) => {
    const part = e.target.closest("[data-due-part]");
    if (part) {
      startRowDeadlineEdit(part.dataset.dueTask, part.dataset.duePart);
      return;
    }
    if (e.target.closest(".row-deadline")) return;
    if (
      suppressHandleClick ||
      e.target.closest("[data-row-title],[data-task-form],.detail-pane")
    )
      return;
    const handle = e.target.closest("[data-drag]");
    if (handle) {
      if (suppressHandleClick) return;
      if (selected !== handle.dataset.drag) {
        selected = handle.dataset.drag;
        renderList();
        showTask();
      }
      focusTask(selected, true);
      return;
    }
    const check = e.target.closest("[data-check]");
    if (check) {
      toggleComplete(check.dataset.check);
      return;
    }
    const row = e.target.closest(".task-row");
    if (row) startTitleEdit(row.dataset.taskId);
  });
  $("task-list").addEventListener("input", (e) => {
    const input = e.target.closest("[data-row-title]");
    if (input) editTitle(input.dataset.rowTitle, input.value);
    const add = e.target.closest("[data-new-priority]");
    if (add) newTaskDrafts[add.dataset.newPriority] = add.value;
  });
  $("task-list").addEventListener("change", (e) => {
    if (e.target.matches('[data-due-edit="date"]'))
      finishRowDeadlineEdit(true, true);
  });
  $("task-list").addEventListener("focusout", (e) => {
    const due = e.target.closest("[data-due-edit]");
    if (due) {
      if (renderingRows) return;
      const next = e.relatedTarget?.closest("[data-due-part]");
      const finished = finishRowDeadlineEdit(true, false);
      if (finished && next)
        startRowDeadlineEdit(next.dataset.dueTask, next.dataset.duePart);
      return;
    }
    const add = e.target.closest("[data-new-priority]");
    if (add) {
      newTaskDrafts[add.dataset.newPriority] = add.value;
      return;
    }
    const input = e.target.closest("[data-row-title]");
    if (!input || renderingRows) return;
    finishRowEdit(input.dataset.rowTitle);
  });
  $("task-list").addEventListener("keydown", (e) => {
    const due = e.target.closest("[data-due-edit]");
    if (due) {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        finishRowDeadlineEdit(true, true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finishRowDeadlineEdit(false, true);
      } else if (
        due.dataset.dueEdit !== "date" &&
        (e.key === "ArrowUp" || e.key === "ArrowDown")
      ) {
        e.preventDefault();
        e.stopPropagation();
        const max = due.dataset.dueEdit === "hour" ? 24 : 60,
          n = Number(due.value) || 0;
        due.value = String(
          (n + (e.key === "ArrowUp" ? 1 : max - 1)) % max,
        ).padStart(2, "0");
      }
      return;
    }
    const add = e.target.closest("[data-new-priority]");
    if (add && e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      add.form.requestSubmit();
      return;
    }
    const input = e.target.closest("[data-row-title]");
    if (!input) return;
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      confirmTitle(input.dataset.rowTitle);
      finishRowEdit(input.dataset.rowTitle, true);
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      const task = tasks.find((t) => t.id === input.dataset.rowTitle);
      if (task) editTitle(task.id, task.confirmedTitle);
      finishRowEdit(input.dataset.rowTitle, true);
    }
  });
  $("task-list").addEventListener("submit", (e) => {
    const form = e.target.closest("[data-task-form]");
    if (!form) return;
    e.preventDefault();
    const input = form.querySelector("input");
    createTask(form.dataset.taskForm, input.value, true);
  });
  function createTask(priority, value, focusAfter, requestedId) {
    const title = value.trim();
    if (!title) return;
    if (!["important", "unimportant"].includes(priority)) return;
    if (!requestedId) {
      newTaskDrafts[priority] = "";
      const input = document.querySelector(`[data-new-priority="${priority}"]`);
      if (input) input.value = "";
    }
    const task = {
      id: requestedId ?? crypto.randomUUID(),
      title,
      confirmedTitle: title,
      confirmedAt: Date.now(),
      notes: "",
      createdAt: Math.max(Date.now(), ...tasks.map((t) => t.createdAt + 1)),
      completedAt: null,
      order: topOrder(false),
      priority,
    };
    redoDeletionHistory.length = 0;
    tasks.unshift(task);
    selected = task.id;
    filter = "active";
    query = "";
    $("search").value = "";
    save();
    renderList();
    showTask();
    requestAI(task.id, "initial");
    if (focusAfter) focusNewTask(priority);
  }
  function focusNewTask(priority = "important") {
    let input = document.querySelector(`[data-new-priority="${priority}"]`);
    if (!input) {
      filter = "active";
      renderList();
      input = document.querySelector(`[data-new-priority="${priority}"]`);
    }
    input?.focus();
  }
  $("add-to-notes").addEventListener("click", async () => {
    const task = current();
    if (!task) return;
    const button = $("add-to-notes");
    button.disabled = true;
    try {
      const result = await InboxTodoHost.addToNotes(structuredClone(task));
      showMessage(
        result.existing ? "This task is already in Notes." : "Added to Notes.",
      );
    } catch (error) {
      showMessage(error.message);
    } finally {
      button.disabled = false;
    }
  });
  window.addEventListener("zenro-tasks-merge", (event) => {
    tasks = event.detail;
    if (revealRequestedTask()) return;
    renderList();
    if (!current()) {
      selected = mobile.matches ? null : tasks[0]?.id || null;
      positionDetail();
      showTask();
    }
  });
  $("detail-title").addEventListener("input", (event) => {
    const title = event.target.value.replace(/[\r\n]+/g, " ");
    editTitle(selected, title);
  });
  $("detail-title").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      confirmTitle();
      editor.focus();
    }
  });
  $("detail-status").addEventListener("click", () => {
    toggleComplete(selected);
    if (document.documentElement.hasAttribute("data-home-editor"))
      parent.postMessage(
        { channel: "inbox-todo", type: "back" },
        location.origin,
      );
  });

  $("update-ai").addEventListener("click", () => {
    if (!StillOpenRouter.isConnected()) {
      showMessage("Connect OpenRouter in settings to update AI.");
      return;
    }
    requestAI(selected, "manual");
  });
  $("priority").addEventListener("change", () => {
    const task = current();
    if (task) moveIntoPriority(task.id, $("priority").value);
  });
  $("edit-estimate").addEventListener("click", () => {
    const task = current();
    if (!task) return;
    const dialog = $("estimate-dialog");
    dialog.dataset.task = task.id;
    const seconds = task.estimatedSeconds;
    setEstimateFields(Math.ceil((seconds || 0) / 60));
    $("estimate-clear").hidden = !seconds;
    dialog.showModal();
    const field = seconds >= 3600 ? $("estimate-hours") : $("estimate-minutes");
    field.focus();
    field.select();
  });
  $("estimate-form").addEventListener("submit", (event) => {
    event.preventDefault();
    saveEstimate();
  });
  $("estimate-form").addEventListener("input", () => {
    $("estimate-feedback").textContent = "";
  });
  $("estimate-cancel").addEventListener("click", () =>
    $("estimate-dialog").close(),
  );
  $("estimate-clear").addEventListener("click", () => saveEstimate(true));
  for (const button of $("estimate-form").querySelectorAll("[data-minutes]")) {
    button.addEventListener("click", () =>
      setEstimateFields(Number(button.dataset.minutes)),
    );
  }
  $("edit-deadline").addEventListener("click", openDeadlinePicker);
  $("deadline-form").addEventListener("submit", (event) => {
    event.preventDefault();
    saveDeadline();
  });
  $("deadline-cancel").addEventListener("click", () =>
    $("deadline-dialog").close(),
  );
  $("deadline-clear").addEventListener("click", () => saveDeadline(true));
  $("deadline-form")
    .querySelectorAll("[data-days]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        const date = new Date(Date.now());
        date.setDate(date.getDate() + Number(button.dataset.days));
        $("due-date").value = StillDeadlines.localString(date).slice(0, 10);
        $("deadline-feedback").textContent = "";
      });
    });
  document.querySelectorAll(".filter").forEach((b) =>
    b.addEventListener("click", () => {
      filter = b.dataset.filter;
      renderList();
      if (!selected) showTask();
    }),
  );
  $("search-toggle").addEventListener("click", () => {
    const open = $("search-wrap").hidden;
    $("search-wrap").hidden = !open;
    $("search-toggle").setAttribute("aria-expanded", open);
    if (open) $("search").focus();
    else {
      query = "";
      $("search").value = "";
      renderList();
      showTask();
    }
  });
  $("search").addEventListener("input", () => {
    query = $("search").value.toLowerCase().trim();
    renderList();
    if (!selected) showTask();
  });
  function deleteSelected() {
    deleteTask(selected);
  }
  function deleteTask(id, redo = false) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    const oldVisible = visible(),
      index = oldVisible.findIndex((t) => t.id === task.id);
    if (rowDeadlineEdit?.id === task.id) rowDeadlineEdit = null;
    if (!redo) redoDeletionHistory.length = 0;
    deletionHistory.push({ task, index: tasks.indexOf(task) });
    tasks = tasks.filter((t) => t.id !== task.id);
    analysisQueue.delete(task.id);
    requestedHashes.delete(task.id);
    const remaining = visible();
    selected =
      mobile.matches ||
      document.documentElement.hasAttribute("data-home-editor")
        ? null
        : remaining[Math.min(index, remaining.length - 1)]?.id || null;
    save();
    renderList();
    showTask();
    if (selected) focusTask(selected);
    else $("task-list").focus();
    StillAlerts.sync(tasks, save);
    $("toast-message").textContent = "Task deleted";
    $("undo").hidden = false;
    $("toast").hidden = false;
  }
  function restoreDeleted() {
    const entry = deletionHistory.pop();
    if (!entry) return;
    redoDeletionHistory.push(entry);
    tasks.splice(Math.min(entry.index, tasks.length), 0, entry.task);
    selected = entry.task.id;
    filter = entry.task.completedAt ? "completed" : "active";
    query = "";
    $("search").value = "";
    save();
    renderList();
    showTask();
    focusTask(selected);
    $("toast").hidden = true;
    StillAlerts.sync(tasks, save);
  }
  $("delete-task").addEventListener("click", deleteSelected);
  $("undo").addEventListener("click", restoreDeleted);
  $("dismiss-toast").addEventListener("click", () => {
    $("toast").hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open], :popover-open")) return;
    if (e.key === "Escape" && !e.defaultPrevented) {
      if (document.documentElement.hasAttribute("data-home-editor")) {
        parent.postMessage(
          { channel: "inbox-todo", type: "back" },
          location.origin,
        );
        return;
      }
      closeDetail();
      return;
    }
    const editing =
      'input,textarea,select,[contenteditable]:not([contenteditable="false"]),.workspace-markdown';
    const rowEditing = e.target.matches("[data-row-title]"),
      textEditing =
        (e.target.closest(editing) ||
          document.activeElement?.closest(editing)) &&
        !rowEditing;
    if (e.defaultPrevented || e.isComposing) return;
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === "z" &&
      !e.shiftKey &&
      !textEditing &&
      !rowEditing &&
      deletionHistory.length
    ) {
      e.preventDefault();
      restoreDeleted();
      return;
    }
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.altKey &&
      ((e.key.toLowerCase() === "y" && !e.shiftKey) ||
        (e.key.toLowerCase() === "z" && e.shiftKey)) &&
      !textEditing &&
      !rowEditing &&
      redoDeletionHistory.length
    ) {
      e.preventDefault();
      const entry = redoDeletionHistory.pop();
      deleteTask(entry.task.id, true);
      return;
    }
    if (
      (e.key === "Delete" || e.key === "Del") &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !textEditing &&
      current()
    ) {
      e.preventDefault();
      deleteSelected();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || textEditing) return;
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && current()) {
      if (rowEditing) finishRowEdit(selected, true);
      e.preventDefault();
      const peers = visible().filter(
        (t) => !!t.completedAt === !!current().completedAt,
      );
      const index = peers.findIndex((t) => t.id === selected),
        down = e.key === "ArrowDown",
        target = peers[index + (down ? 1 : -1)];
      if (target) moveTask(selected, target.id, down);
    }
    if (e.key.toLowerCase() === "n" && !rowEditing) {
      e.preventDefault();
      if (mobile.matches) closeDetail();
      focusNewTask();
    }
  });
  mobile.addEventListener("change", () => positionDetail(true));
  window.addEventListener("storage", (e) => {
    if (e.key === key && e.newValue !== null) {
      $("storage-status").textContent =
        "Changed in another tab · reload to sync";
    }
  });
  function assignPriority(task, priority) {
    if (priority === "urgent" && task.priority !== "urgent")
      task.urgentBasePriority = task.priority;
    else if (priority !== "urgent") task.urgentBasePriority = undefined;
    task.priority = priority;
  }
  function moveIntoPriority(id, priority) {
    const task = tasks.find((t) => t.id === id);
    if (!task || !["urgent", "important", "unimportant"].includes(priority))
      return;
    assignPriority(task, priority);
    task.order = topOrder(!!task.completedAt, task.id);
    const changed = selected !== id;
    selected = id;
    save();
    renderList();
    if (changed) showTask();
    else updateTaskMeta();
    if (!mobile.matches) focusTask(id);
  }
  function formatEstimate(seconds) {
    if (!seconds) return "";
    const minutes = Math.ceil(seconds / 60);
    return minutes < 60
      ? `${minutes}m`
      : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`;
  }
  function updateTaskMeta() {
    const task = current();
    if (!task) return;
    const priority = $("priority");
    priority.value = task.completedAt ? task.priority : effectivePriority(task);
    priority.title =
      priority.value !== task.priority
        ? "Automatically marked urgent because of the deadline"
        : `Task priority · ${sectionLabels[priority.value]}`;
    const estimate = formatEstimate(task.estimatedSeconds);
    $("estimate-label").textContent = estimate || "Set estimate";
    $("edit-estimate").setAttribute(
      "aria-label",
      estimate
        ? `Edit estimated work time, ${estimate}`
        : "Set estimated work time",
    );
    updateDeadlineSummary(task);
  }
  function deadlineText(date, today) {
    const sameDay = (other) => date.toDateString() === other.toDateString();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const day = sameDay(today)
      ? "Today"
      : sameDay(tomorrow)
        ? "Tomorrow"
        : date.toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year:
              date.getFullYear() !== today.getFullYear()
                ? "numeric"
                : undefined,
          });
    return fullDeadlineText(date, day);
  }
  function fullDeadlineText(date, day = date.toLocaleDateString()) {
    return `${day} ${StillDeadlines.localString(date).slice(11, 16)}`;
  }
  let lastDeadlineKey;
  function updateDeadlineSummary(task, clock = Date.now()) {
    if (!task) return;
    const at = task.deadline?.at;
    const hasDeadline = Number.isFinite(at);
    const reference = task.completedAt || clock;
    const late = hasDeadline && at < reference;
    const overdue = late && !task.completedAt;
    const countdown = $("deadline-countdown");
    const duration = hasDeadline ? StillDeadlines.format(at, reference) : "—";
    if (countdown.textContent !== duration) countdown.textContent = duration;

    // The duration changes every second. Only relabel the date and controls
    // when their meaning changes, including at local midnight and completion.
    const today = new Date(clock);
    const key = `${at}:${today.toDateString()}:${today.getTimezoneOffset()}:${task.completedAt}:${late}`;
    if (key === lastDeadlineKey) return;
    lastDeadlineKey = key;
    let caption = "Time left";
    if (overdue) caption = "Overdue by";
    else if (task.completedAt && hasDeadline) {
      caption = late ? "Late by" : "Early by";
      if (at === reference) caption = "On time";
    }
    countdown.setAttribute("aria-label", caption);
    $("countdown-field").title = caption;
    $("countdown-field").classList.toggle("overdue", overdue);
    const date = hasDeadline ? new Date(at) : null;
    const button = $("edit-deadline");
    $("deadline-label").textContent = date
      ? deadlineText(date, today)
      : "Set due date";
    button.title = date
      ? `${overdue ? "Overdue" : "Due"} ${fullDeadlineText(date)}`
      : "Set due date";
    button.setAttribute("aria-label", button.title);
  }
  function findDueButton(id, part) {
    return [...document.querySelectorAll("[data-due-part]")].find(
      (el) => el.dataset.dueTask === id && el.dataset.duePart === part,
    );
  }
  function renderRowDeadlineInput(id, part, value) {
    const button = findDueButton(id, part);
    if (!button) return;
    const input = document.createElement("input");
    input.className = `row-due-input row-due-${part}`;
    input.dataset.dueEdit = part;
    input.dataset.dueTask = id;
    input.type = part === "date" ? "date" : "text";
    input.value = value;
    input.setAttribute("aria-label", `Deadline ${part}`);
    input.setAttribute("enterkeyhint", "done");
    if (part !== "date") {
      input.inputMode = "numeric";
      input.maxLength = 2;
      input.pattern = "[0-9]{1,2}";
    }
    rowDeadlineEdit = { id, part };
    button.hidden = true;
    button.before(input);
    input.focus({ preventScroll: true });
    if (part !== "date") input.select();
  }
  function startRowDeadlineEdit(id, part) {
    if (!["date", "hour", "minute"].includes(part)) return;
    if (rowDeadlineEdit) {
      if (rowDeadlineEdit.id === id && rowDeadlineEdit.part === part) {
        document.querySelector("[data-due-edit]")?.focus();
        return;
      }
      if (!finishRowDeadlineEdit(true, false)) return;
    }
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    if (selected !== id) {
      document.activeElement?.blur();
      selected = id;
      renderList();
      showTask();
    }
    const date = task.deadline ? new Date(task.deadline.at) : new Date();
    const values = {
      date: StillDeadlines.localString(date).slice(0, 10),
      hour: String(date.getHours()).padStart(2, "0"),
      minute: String(date.getMinutes()).padStart(2, "0"),
    };
    renderRowDeadlineInput(id, part, values[part]);
    if (part === "date") {
      try {
        document.querySelector('[data-due-edit="date"]')?.showPicker?.();
      } catch {}
    }
  }
  function finishRowDeadlineEdit(commit, focus) {
    const state = rowDeadlineEdit,
      input = document.querySelector("[data-due-edit]");
    if (!state || !input) {
      rowDeadlineEdit = null;
      return true;
    }
    const task = tasks.find((t) => t.id === state.id);
    if (!task) {
      rowDeadlineEdit = null;
      input.remove();
      return true;
    }
    let parsed = null;
    if (commit) {
      if (state.part === "date" && input.value === "") parsed = null;
      else {
        const local = task.deadline
          ? StillDeadlines.localString(new Date(task.deadline.at))
          : null;
        if (state.part === "date") {
          parsed = editedDeadline(task, input.value, local?.slice(11, 16));
        } else {
          const number = Number(input.value),
            max = state.part === "hour" ? 23 : 59;
          if (!/^\d{1,2}$/.test(input.value) || number < 0 || number > max) {
            showMessage(`Enter ${state.part} from 0 to ${max}.`);
            input.focus();
            input.select();
            return false;
          }
          const time = local.slice(11, 16).split(":");
          time[state.part === "hour" ? 0 : 1] = String(number).padStart(2, "0");
          parsed = editedDeadline(task, local.slice(0, 10), time.join(":"));
        }
        if (!parsed) {
          showMessage("Choose a valid local date and time.");
          input.focus();
          return false;
        }
      }
    }
    rowDeadlineEdit = null;
    input.remove();
    const button = findDueButton(state.id, state.part);
    if (button) button.hidden = false;
    const changed =
      commit &&
      (task.deadline
        ? !parsed ||
          StillDeadlines.localString(new Date(task.deadline.at)) !==
            StillDeadlines.localString(parsed)
        : !!parsed);
    if (changed) {
      setManualDeadline(task, parsed);
      finishTimingChange();
    } else refreshDeadlineRows();
    if (focus)
      findDueButton(state.id, state.part)?.focus({ preventScroll: true });
    return true;
  }
  function editedDeadline(task, day, time) {
    const previous = task.deadline ? new Date(task.deadline.at) : null;
    const local = previous && StillDeadlines.localString(previous);
    // A minute-only control must not silently round an existing reminder.
    if (local && `${day}T${time}` === local.slice(0, 16)) return previous;
    let seconds = "00";
    if (local && time === local.slice(11, 16)) seconds = local.slice(17);
    else if (!time || (!previous && time === "23:59")) seconds = "59";
    return StillDeadlines.localDate(`${day}T${time || "23:59"}:${seconds}`);
  }
  function setManualDeadline(task, date) {
    task.deadlineOverride = true;
    task.alerted = null;
    const local = date ? StillDeadlines.localString(date) : null;
    task.deadline = date
      ? {
          at: date.getTime(),
          kind: "calendar",
          local,
          expression: "Manually set deadline",
          key: `manual:${local}`,
          anchor: Date.now(),
          source: "manual",
          parserVersion: 3,
        }
      : null;
  }
  function setEstimateFields(minutes) {
    $("estimate-hours").value = Math.floor(minutes / 60);
    $("estimate-minutes").value = minutes % 60;
    $("estimate-feedback").textContent = "";
  }
  function saveEstimate(clear = false) {
    const task = current();
    const dialog = $("estimate-dialog");
    if (!task || dialog.dataset.task !== task.id) return;
    const minutes =
      Number($("estimate-hours").value) * 60 +
      Number($("estimate-minutes").value);
    if (
      !clear &&
      (!Number.isInteger(minutes) || minutes < 1 || minutes > 720 * 60)
    ) {
      $("estimate-feedback").textContent =
        "Enter a duration from 1 minute to 720 hours.";
      return;
    }
    dialog.close();
    if (!clear && Math.ceil(task.estimatedSeconds / 60) === minutes) return;
    task.estimatedSeconds = clear ? null : minutes * 60;
    task.estimateEditedAt = Date.now();
    task.alerted = null;
    finishTimingChange();
  }
  function openDeadlinePicker() {
    const task = current();
    if (!task) return;
    const dialog = $("deadline-dialog");
    dialog.dataset.task = task.id;
    const local = StillDeadlines.localString(
      new Date(task.deadline?.at ?? Date.now()),
    );
    $("due-date").value = local.slice(0, 10);
    $("due-time").value = task.deadline ? local.slice(11, 16) : "23:59";
    $("deadline-clear").hidden = !task.deadline;
    $("deadline-feedback").textContent = "";
    dialog.showModal();
  }
  function saveDeadline(clear = false) {
    const task = current();
    const dialog = $("deadline-dialog");
    if (!task || dialog.dataset.task !== task.id) return;
    let date = null;
    if (!clear) {
      date = editedDeadline(task, $("due-date").value, $("due-time").value);
      if (!date) {
        $("deadline-feedback").textContent =
          "Choose a valid local date and time.";
        return;
      }
    }
    dialog.close();
    if (date && date.getTime() === task.deadline?.at) return;
    setManualDeadline(task, date);
    finishTimingChange();
  }
  function finishTimingChange() {
    $("deadline-feedback").textContent = "";
    save();
    renderList();
    updateTaskMeta();
    updateAIButton();
    StillAlerts.sync(tasks, save);
  }
  // Only the visible timers need work each second. Rebuild the date fields
  // and the row references together when the task list or its timing changes.
  const countdownRows = new Map();
  function refreshDeadlineRows() {
    countdownRows.clear();
    const byId = new Map(tasks.map((task) => [task.id, task]));
    document.querySelectorAll("[data-row-deadline]").forEach((container) => {
      const task = byId.get(container.dataset.rowDeadline);
      if (!task) return;
      const exists = !!task.deadline,
        date = exists ? new Date(task.deadline.at) : null;
      container.classList.toggle("no-deadline", !exists);
      container.querySelector(".row-clock-parts").hidden = !exists;
      const label = container.querySelector(".due-label");
      container.classList.toggle(
        "needs-ai",
        ["disconnected", "needs-analysis", "error", "pending"].includes(
          task.aiState,
        ),
      );
      label.hidden = !exists && !container.classList.contains("needs-ai");
      label.textContent =
        task.aiState === "pending"
          ? "AI…"
          : task.aiState === "error"
            ? "AI failed"
            : task.deadlineOverride
              ? "Manual"
              : task.aiState === "disconnected"
                ? "Connect AI"
                : task.aiState === "needs-analysis"
                  ? "Update AI"
                  : task.deadline?.source === "openrouter"
                    ? "AI"
                    : "Due";
      label.title = task.aiError || "Deadline analysis";
      const values = exists
        ? {
            date: date.toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
            }),
            hour: String(date.getHours()).padStart(2, "0"),
            minute: String(date.getMinutes()).padStart(2, "0"),
          }
        : { date: "+ date" };
      const localDate = date && fullDeadlineText(date);
      container.querySelectorAll("[data-due-part]").forEach((button) => {
        const part = button.dataset.duePart;
        button.textContent = values[part] || "";
        button.title = `Edit deadline ${part}${exists ? ` · ${localDate}` : ""}`;
        button.setAttribute("aria-label", button.title);
      });
      const countdown = container.querySelector("[data-countdown]");
      countdown.hidden = !exists;
      if (!exists) return;
      countdown.dateTime = date.toISOString();
      countdown.title = [
        `Due ${localDate}`,
        task.deadline.expression,
        task.estimatedSeconds &&
          `Estimated work ${formatEstimate(task.estimatedSeconds)}`,
      ]
        .filter(Boolean)
        .join(" · ");
      countdown.setAttribute("aria-label", countdown.title);
      countdownRows.set(countdown, task);
    });
    updateCountdowns();
  }
  function updateCountdowns() {
    const clock = Date.now();
    for (const [el, task] of countdownRows) {
      const at = task.deadline.at;
      const value = StillDeadlines.format(at, task.completedAt || clock);
      if (el.textContent !== value) el.textContent = value;
      el.classList.toggle("overdue", !task.completedAt && at < clock);
    }
    $("local-clock").textContent =
      `${new Date(clock).toLocaleString()} · ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
    updateDeadlineSummary(current(), clock);
  }
  const analysisQueue = new Map(),
    requestedHashes = new Map(),
    activeAnalysisTasks = new Set();
  let analyzing = 0,
    nextAnalysisAt = 0,
    analysisTimer = null;
  const taskText = (task) => `${task.title}\n${task.notes}`;
  const hash = StillDeadlines.hash;
  function applyDeadline(task, deadline) {
    if (task.deadlineOverride) return;
    const previous = task.deadline;
    if (deadline?.kind === "relative" && previous?.key === deadline.key) {
      deadline = {
        ...deadline,
        at: previous.at,
        anchor: previous.anchor,
        local: previous.local,
      };
    }
    if (previous?.key !== deadline?.key) {
      task.alerted = null;
    }
    task.deadline = deadline;
  }
  function editTitle(id, value) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    task.title = value;
    if (selected === id && $("detail-title").value !== value)
      $("detail-title").value = value;
    save();
    updateRow(task);
  }
  function confirmTitle(id = selected) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    task.title = task.title.trim() || "Untitled task";
    if (selected === id) $("detail-title").value = task.title;
    updateRow(task);
    if (task.title === task.confirmedTitle) {
      save();
      return;
    }
    task.confirmedTitle = task.title;
    task.confirmedAt = Date.now();
    save();
    requestAI(task.id, "title-confirmed");
  }
  function updateAIButton() {
    const task = current();
    const pending = requestedHashes.has(selected);
    const failed = task?.aiState === "error" && !pending;
    const button = $("update-ai");
    const label = pending ? "Updating…" : "Update task";
    const hasContext = !!task?.notes?.trim();
    button.disabled = pending || !!task?.completedAt || !hasContext;
    button.setAttribute("aria-busy", String(pending));
    button.setAttribute("aria-label", label);
    button.classList.toggle("has-error", failed && hasContext);
    let description;
    if (task?.completedAt) description = "Reopen the task to update it";
    else if (pending) description = "Estimating the due date and work time…";
    else if (!hasContext) description = "Add task notes to provide context";
    else if (failed) description = task.aiError;
    if (description) button.setAttribute("aria-description", description);
    else button.removeAttribute("aria-description");
    $("ai-result-status").textContent = label;
  }
  function requestAI(id, trigger) {
    const task = tasks.find((t) => t.id === id);
    if (!task || (trigger === "manual" && !task.notes?.trim())) return;
    if (!["initial", "title-confirmed", "manual"].includes(trigger)) return;
    const fingerprint = hash(taskText(task));
    const confirmed = window.InboxTodoHost?.confirmTitle;
    if (!StillOpenRouter.isConnected() && !confirmed) {
      task.aiState = "disconnected";
      task.aiError = "Connect OpenRouter in settings, then choose Update task.";
      save();
      updateAIButton();
      refreshDeadlineRows();
      showMessage(task.aiError);
      return;
    }
    if (
      task.completedAt ||
      (!confirmed &&
        trigger !== "manual" &&
        task.analysisHash === fingerprint) ||
      requestedHashes.get(id) === fingerprint
    )
      return;
    // Keep the saved timing and reminders in effect until a replacement arrives.
    const explicitUpdate = trigger === "manual";
    const previousAnalysis = {
      aiState: task.aiState,
      aiError: task.aiError,
      aiEvidence: task.aiEvidence,
      aiInput: task.aiInput,
      aiRequestedAt: task.aiRequestedAt,
    };
    task.aiState = "pending";
    task.aiError = null;
    task.aiInput = taskText(task);
    task.aiRequestedAt = Date.now();
    save();
    renderList();
    updateTaskMeta();
    StillAlerts.sync(tasks, save);
    requestedHashes.set(id, fingerprint);
    analysisQueue.set(id, {
      fingerprint,
      text: taskText(task),
      anchor: task.confirmedAt || Date.now(),
      confirmedAt: confirmed ? task.confirmedAt || task.createdAt : undefined,
      updateRequest: explicitUpdate ? crypto.randomUUID() : undefined,
      previousAnalysis,
      manualDeadline: task.deadlineOverride,
      previousDeadline: task.deadline,
      previousEstimateEdit: task.estimateEditedAt,
    });
    updateAIButton();
    runAnalysis();
  }
  async function runAnalysis() {
    if (analyzing >= 2 || !analysisQueue.size) return;
    const entry = [...analysisQueue.entries()].find(
      ([id]) => !activeAnalysisTasks.has(id),
    );
    if (!entry) return;
    if (Date.now() < nextAnalysisAt) {
      if (!analysisTimer)
        analysisTimer = setTimeout(() => {
          analysisTimer = null;
          runAnalysis();
        }, nextAnalysisAt - Date.now());
      return;
    }
    const [id, job] = entry;
    analysisQueue.delete(id);
    nextAnalysisAt = Date.now() + 3100;
    analyzing++;
    activeAnalysisTasks.add(id);
    runAnalysis();
    try {
      const pendingTask = tasks.find((t) => t.id === id);
      if (
        !pendingTask ||
        pendingTask.completedAt ||
        (!job.confirmedAt && !StillOpenRouter.isConnected()) ||
        hash(taskText(pendingTask)) !== job.fingerprint
      )
        return;
      const response = job.confirmedAt
        ? await InboxTodoHost.confirmTitle(
            id,
            job.confirmedAt,
            StillOpenRouter.isConnected(),
            job.updateRequest,
          )
        : {
            analysis: await StillOpenRouter.detect(job.text, job.anchor, {
              taskId: pendingTask.rulePolicy ? id : undefined,
              estimateWork: pendingTask.rulePolicy?.estimateWork,
            }),
          };
      const result = response.analysis;
      const replaceManualTiming =
        response.manualOverrides === false ||
        (!job.confirmedAt && !!job.updateRequest);
      const updateEstimate = !job.previousEstimateEdit || replaceManualTiming;
      const task = tasks.find((t) => t.id === id);
      if (
        (!result || response.estimateOnly) &&
        task &&
        task.aiState === "pending" &&
        (task.confirmedAt || task.createdAt) === job.confirmedAt
      ) {
        Object.assign(task, job.previousAnalysis);
        if (
          result &&
          updateEstimate &&
          task.estimateEditedAt === job.previousEstimateEdit
        )
          task.estimatedSeconds = result.estimatedSeconds;
        save();
        renderList();
        updateTaskMeta();
        return;
      }
      if (
        result &&
        task &&
        !task.completedAt &&
        hash(taskText(task)) === job.fingerprint &&
        StillOpenRouter.isConnected()
      ) {
        // A date edited while AI was working takes precedence.
        if (
          job.manualDeadline &&
          replaceManualTiming &&
          task.deadline === job.previousDeadline
        )
          task.deadlineOverride = false;
        applyDeadline(task, result.deadline);
        // An estimate can be edited or cleared while the request is in flight.
        if (
          updateEstimate &&
          task.estimateEditedAt === job.previousEstimateEdit &&
          result.estimatedSeconds != null
        ) {
          task.estimatedSeconds = result.estimatedSeconds;
          task.estimateEditedAt = undefined;
        }
        task.analysisHash = job.fingerprint;
        task.aiState = "success";
        task.aiError = null;
        task.aiEvidence = result.evidence;
        task.aiInput = job.text;
        save();
        renderList();
        updateTaskMeta();
        StillAlerts.sync(tasks, save);
      }
    } catch (error) {
      const task = tasks.find((t) => t.id === id);
      if (task && hash(taskText(task)) === job.fingerprint) {
        task.aiState = "error";
        task.aiError = error.message || "OpenRouter request failed";
        task.aiEvidence = error.evidence || {
          requestId: null,
          receivedAt: Date.now(),
          networkError: task.aiError,
        };
        task.aiInput = job.text;
        save();
        if (selected === id) showMessage(task.aiError);
      }
    } finally {
      if (requestedHashes.get(id) === job.fingerprint)
        requestedHashes.delete(id);
      updateAIButton();
      refreshDeadlineRows();
      activeAnalysisTasks.delete(id);
      analyzing--;
      runAnalysis();
    }
  }
  function showMessage(message) {
    $("toast-message").textContent = message;
    $("undo").hidden = true;
    $("toast").hidden = false;
  }
  function connectionStatus() {
    $("openrouter-status").textContent = StillOpenRouter.status();
    $("openrouter-disconnect").hidden = !StillOpenRouter.isConnected();
    $("openrouter-connect").hidden =
      !!window.InboxTodoHost && StillOpenRouter.isConnected();
    $("openrouter-connect").textContent = window.InboxTodoHost
      ? "Enable AI"
      : StillOpenRouter.isConnected()
        ? "Reconnect OpenRouter"
        : "Connect OpenRouter";
    $("openrouter-disconnect").textContent = window.InboxTodoHost
      ? "Disable AI"
      : "Disconnect";
    updateAIButton();
  }
  $("settings-open").addEventListener("click", () => {
    $("ntfy-topic").value = StillAlerts.topic();
    $("ntfy-token").value = StillAlerts.token();
    connectionStatus();
    $("settings-dialog").showModal();
  });
  $("settings-close").addEventListener("click", () =>
    $("settings-dialog").close(),
  );
  $("openrouter-connect").addEventListener("click", () =>
    StillOpenRouter.connect().catch(() => {
      $("openrouter-status").textContent =
        "Connection could not start. Try again.";
    }),
  );
  $("openrouter-disconnect").addEventListener("click", () => {
    StillOpenRouter.disconnect();
    analysisQueue.clear();
    requestedHashes.clear();
    updateAIButton();
  });
  StillOpenRouter.onStatus(connectionStatus);
  connectionStatus();
  $("enable-notifications").addEventListener("click", async () => {
    $("notification-status").textContent = await StillAlerts.enable();
  });
  $("ntfy-save").addEventListener("click", async () => {
    try {
      await StillAlerts.configure(
        $("ntfy-topic").value.trim(),
        $("ntfy-token").value,
      );
      StillAlerts.sync(tasks, save);
    } catch (e) {
      $("ntfy-status").textContent = e.message;
    }
  });
  StillAlerts.onStatus((message) => {
    $("ntfy-status").textContent = message;
  });
  let zoneToken = `${Intl.DateTimeFormat().resolvedOptions().timeZone}:${new Date().getTimezoneOffset()}`;
  function tick() {
    const nextZone = `${Intl.DateTimeFormat().resolvedOptions().timeZone}:${new Date().getTimezoneOffset()}`;
    const zoneChanged = nextZone !== zoneToken;
    if (zoneChanged) {
      zoneToken = nextZone;
      for (const task of tasks) {
        if (
          task.deadline?.kind === "calendar" &&
          task.deadline.local &&
          task.deadline.expression !== "Linked calendar event"
        ) {
          const date = StillDeadlines.localDate(task.deadline.local);
          if (date) task.deadline.at = date.getTime();
        }
      }
      save();
    }
    const signature = tasks
      .map((t) => `${t.id}:${effectivePriority(t)}`)
      .join("|");
    if (signature !== groupSignature && !dragId && !pointerDrag) {
      renderList();
      updateTaskMeta();
    } else if (zoneChanged) refreshDeadlineRows();
    else updateCountdowns();
    StillAlerts.tick(tasks, save, showMessage);
    StillAlerts.sync(tasks, save);
  }
  // Remove timers produced by the retired local text parser. No automatic AI calls on reload.
  for (const task of tasks) {
    if (!task.deadlineOverride && task.deadline?.source === "local") {
      task.deadline = null;
      if (!task.estimateEditedAt) task.estimatedSeconds = null;
      task.analysisHash = null;
      task.alerted = null;
      task.aiState = "needs-analysis";
      task.aiError =
        "Choose Update task to calculate the deadline and work estimate.";
    }
  }
  for (const task of tasks) {
    if (task.aiState === "needs-analysis")
      task.aiError =
        "Choose Update task to calculate the deadline and work estimate.";
  }
  renderList();
  showTask();
  // Rendering a connected or offline copy is not a user edit.
  if (!window.InboxTodoHost || !storageOk) save();
  setInterval(tick, 1000);
  window.addEventListener("focus", tick);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });
  StillOpenRouter.finish()
    .then(connectionStatus)
    .catch(() => {});
  tick();
})();
