import {
  noteTitle,
  noteDocument,
  taskFromNote,
  consolidateRecoveryCopies,
  isNoteFolder,
} from "./workspace-data.mjs";
import {
  compactNoteTimestamp,
  manualNotes,
  moveNote,
  noteTimestamp,
  noteSections,
  assignFolder,
  selectNotes,
} from "./notes-list.mjs?v=6";
import {
  folderDialog,
  icon,
  showNoteMenu,
  showFolderMenu,
  showSortMenu,
  sortOptions,
} from "./notes-menus.js";
import { createRowGesture } from "./workspace-input.mjs";

const $ = (id) => document.getElementById(id);
const host = window.InboxTodoHost;
const initialNotes = host.initial();
const initialItems = consolidateRecoveryCopies(initialNotes);
let notes = initialItems.filter((item) => !isNoteFolder(item)),
  folders = initialItems.filter(isNoteFolder),
  selected = null,
  loading = false,
  pendingTask = null;
let selection = { ids: new Set(), anchor: null };
let visibleIds = [];
let selecting = false;
const filteredCollapsed = new Set();
const revealedFolders = new Set();
function resetFilteredFolders() {
  filteredCollapsed.clear();
  revealedFolders.clear();
}
const converting = new Set();
let noticeTimer;
const viewKey = "zenro.notes.list-view.v1";
const view = {
  sort: "manual",
  dateField: "created",
  from: "",
  to: "",
  expanded: false,
  groupByFolder: folders.length > 0,
  collapsed: [],
};
try {
  const saved = JSON.parse(localStorage.getItem(viewKey) || "{}");
  for (const key of Object.keys(view))
    if (typeof saved[key] === typeof view[key]) view[key] = saved[key];
} catch {}
if (!Array.isArray(view.collapsed)) view.collapsed = [];
if (!sortOptions.has(view.sort)) view.sort = "manual";
const sort = $("sort-notes");
const dateField = $("notes-date-field");
const filter = $("toggle-date-filter");
for (const [control, key] of [
  [dateField, "dateField"],
  [$("notes-date-from"), "from"],
  [$("notes-date-to"), "to"],
]) {
  control.value = view[key];
  if (control instanceof HTMLSelectElement && control.selectedIndex === -1)
    control.selectedIndex = 0;
  view[key] = control.value;
  control.onchange = () => {
    resetFilteredFolders();
    view[key] = control.value;
    saveView();
  };
}
let dragging = null;
const editedDateIcon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 5 5M4 20l4-1L21 6a2.1 2.1 0 0 0-3-3L5 16z"/></svg>';
updateListTools();

function updateListTools() {
  const [field, direction] = view.sort.split("-");
  sort.dataset.order = direction || "manual";
  sort.toggleAttribute("data-grouped", view.groupByFolder);
  sort.title = [
    sortOptions.get(view.sort),
    view.groupByFolder && "Grouped by folder",
  ]
    .filter(Boolean)
    .join(" · ");
  $("notes-sort-label").textContent =
    { created: "Created", edited: "Edited" }[field] ||
    (view.groupByFolder ? "Folders" : "Sort");
  $("notes-date-filter").hidden = !view.expanded;
  filter.setAttribute("aria-expanded", String(view.expanded));
  const filtered = !!(view.from || view.to);
  filter.toggleAttribute("data-active", filtered);
  filter.title = filtered
    ? `Filter notes by date · ${dateField.selectedOptions[0].text} filter active`
    : "Filter notes by date";
  filter.setAttribute("aria-label", filter.title);
  $("clear-date-filter").disabled = !filtered;
}
function saveView() {
  persistView();
  render();
}
function persistView() {
  updateListTools();
  try {
    localStorage.setItem(viewKey, JSON.stringify(view));
  } catch {}
}
sort.onclick = () =>
  showSortMenu(sort, view, (change) => {
    Object.assign(view, change);
    saveView();
  });

function clearDrop() {
  document
    .querySelectorAll(".note-row.drop-before,.note-row.drop-after")
    .forEach((row) => row.classList.remove("drop-before", "drop-after"));
}
function reorder(id, targetId, after) {
  if (view.groupByFolder) {
    const target = notes.find((note) => note.id === targetId);
    if (!target) return;
    notes = assignFolder(notes, new Set([id]), target.noteFolderId);
  }
  notes = moveNote(notes, id, targetId, after);
  save();
  render();
}
// Leave the row free for scrolling. Only the grip claims a touch drag.
function noteGrip(row) {
  const grip = document.createElement("span");
  grip.className = "note-grip";
  grip.dataset.rowControl = "";
  grip.setAttribute("aria-hidden", "true");
  grip.onclick = (event) => event.stopPropagation();
  grip.oncontextmenu = (event) => event.preventDefault();
  grip.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    const id = event.pointerId;
    grip.setPointerCapture(id);
    row.classList.add("dragging");
    const list = $("note-list");
    let target = null;
    let after = false;
    let scroll = 0;
    let y = event.clientY;
    const mark = () => {
      const rect = list.getBoundingClientRect();
      clearDrop();
      target = document
        .elementFromPoint(rect.left + rect.width / 2, y)
        ?.closest(".note-row");
      if (!target || target === row || !list.contains(target)) {
        target = null;
        return;
      }
      after = y > target.getBoundingClientRect().top + target.offsetHeight / 2;
      target.classList.add(after ? "drop-after" : "drop-before");
    };
    const tick = () => {
      if (!grip.isConnected) return;
      const rect = list.getBoundingClientRect();
      const delta = y < rect.top + 32 ? -6 : y > rect.bottom - 32 ? 6 : 0;
      if (!delta) return;
      const previous = list.scrollTop;
      list.scrollTop += delta;
      if (previous === list.scrollTop) return;
      mark();
      scroll = requestAnimationFrame(tick);
    };
    grip.onpointermove = (move) => {
      if (move.pointerId !== id) return;
      y = move.clientY;
      mark();
      cancelAnimationFrame(scroll);
      scroll = requestAnimationFrame(tick);
    };
    grip.onpointerup =
      grip.onlostpointercapture =
      grip.onpointercancel =
        (end) => {
          if (end.pointerId !== id) return;
          cancelAnimationFrame(scroll);
          grip.onpointermove =
            grip.onpointerup =
            grip.onlostpointercapture =
            grip.onpointercancel =
              null;
          row.classList.remove("dragging");
          clearDrop();
          if (end.type === "pointerup" && target)
            reorder(row.dataset.noteId, target.dataset.noteId, after);
        };
  };
  return grip;
}
const editor = window.WorkspaceRuntime.createEditor({
  el: $("editor-mount"),
  actions: $("note-editor-actions"),
  sourceToggle: $("source-toggle"),
  label: "Note text",
  documents: () => notes.filter((note) => !note.recoveredFrom),
  openDocument: (id) => open(id),
});
function current() {
  return notes.find((note) => note.id === selected && !note.recoveredFrom);
}
function notice(text) {
  clearTimeout(noticeTimer);
  $("notes-notice").textContent = text;
  $("notes-notice").hidden = false;
  noticeTimer = setTimeout(() => ($("notes-notice").hidden = true), 8000);
}
function save() {
  try {
    host.save([...notes, ...folders]);
    $("storage-status").textContent = "Saving…";
  } catch (error) {
    $("storage-status").textContent = error.message;
  }
}
function count() {
  const words = (current()?.notes.match(/\S+/g) || []).length;
  $("word-count").textContent = `${words} words`;
}
function availableFolders() {
  return folders.filter((folder) => !folder.recoveredFrom);
}
function selectedIds() {
  return new Set(visibleIds.filter((id) => selection.ids.has(id)));
}
function updateSelectionTools() {
  $("selection-tools").hidden = !selecting;
  $("notes-main-tools").hidden = selecting;
  $("note-list").classList.toggle("selecting", selecting);
  const picked = selectedIds();
  $("note-list").dataset.highlightItems = selecting || picked.size > 1
    ? notes.filter((item) => picked.has(item.id)).map((item) => item.notes || item.title).join("\n\n")
    : "";
  if (!selecting) return;
  const count = picked.size;
  $("selection-count").textContent = `${count} selected`;
  $("move-selected").disabled = !count;
}
function noteMenu(anchor, ids) {
  showNoteMenu(anchor, {
    folders: availableFolders(),
    canUnfile: notes.some((item) => ids.has(item.id) && item.noteFolderId),
    onMove: (id) => fileNotes(ids, id),
    onCreate: () => editFolder(null, ids),
  });
}
const noteGesture = createRowGesture();
function toggleTouchNote(id) {
  selection = selecting
    ? selectNotes(selection, visibleIds, id, { ctrlKey: true })
    : { ids: new Set([id]), anchor: id };
  if (!selection.ids.size) return cancelSelection();
  selecting = true;
  markSelection();
}
$("move-selected").onclick = () => noteMenu($("move-selected"), selectedIds());
function cancelSelection() {
  selecting = false;
  selection = { ids: new Set(selected ? [selected] : []), anchor: selected };
  markSelection();
}
$("stop-selection").onclick = cancelSelection;
function markSelection() {
  updateSelectionTools();
  for (const row of $("note-list").querySelectorAll(".note-row")) {
    const active = selection.ids.has(row.dataset.noteId);
    row.classList.toggle("selected", active);
    row.toggleAttribute("data-row-selected", selecting && active);
    row.setAttribute("aria-pressed", String(active));
  }
}
function expandFolder(id) {
  filteredCollapsed.delete(id);
  view.collapsed = view.collapsed.filter((key) => key !== id);
}
function fileNotes(ids, folderId) {
  if (
    folderId &&
    !availableFolders().some((folder) => folder.id === folderId)
  ) {
    notice("This folder is no longer available.");
    return;
  }
  notes = assignFolder(notes, ids, folderId);
  selecting = false;
  expandFolder(folderId || "");
  save();
  saveView();
  const list = $("note-list");
  const target = ids.size
    ? list.querySelector(".selected")
    : [...list.querySelectorAll("[data-folder-id]")].find(
        (row) => row.dataset.folderId === folderId,
      );
  target?.scrollIntoView({ block: "nearest" });
}
function editFolder(folder, ids = new Set()) {
  folderDialog({
    folder,
    validate(name) {
      if (!name) return "Enter a folder name.";
      const key = name.toLocaleLowerCase();
      if (
        key === "unfiled" ||
        availableFolders().some(
          (item) =>
            item.id !== folder?.id && item.title.toLocaleLowerCase() === key,
        )
      )
        return "This folder name is already in use.";
    },
    onConfirm(title) {
      if (folder) {
        const current = folders.find((item) => item.id === folder.id);
        if (!current) return notice("This folder is no longer available.");
        current.title = title;
        current.updatedAt = Date.now();
        save();
        render();
        return;
      }
      const id = crypto.randomUUID();
      folders.push({
        id,
        kind: "note-folder",
        title,
        notes: "",
        createdAt: Date.now(),
      });
      view.groupByFolder = true;
      if (!ids.size) revealedFolders.add(id);
      fileNotes(ids, id);
    },
  });
}
function removeFolder(folder) {
  folderDialog({
    folder,
    remove: true,
    onConfirm() {
      folders = folders.filter((item) => item.id !== folder.id);
      const ids = new Set(
        notes
          .filter((note) => note.noteFolderId === folder.id)
          .map((note) => note.id),
      );
      expandFolder(folder.id);
      if (!availableFolders().length) view.groupByFolder = false;
      fileNotes(ids, null);
    },
  });
}
function folderHeading(section, collapsed, filtering) {
  const { id, title, items } = section;
  const row = document.createElement("div");
  row.className = "note-folder";
  row.dataset.folderId = id;
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "note-folder-toggle";
  toggle.setAttribute("aria-expanded", String(!collapsed));
  toggle.setAttribute("aria-label", title);
  toggle.title = title;
  const name = document.createElement("span");
  name.textContent = title;
  const count = document.createElement("span");
  count.textContent = String(items.length);
  toggle.append(icon(collapsed ? "down" : "up"), name, count);
  toggle.onclick = (event) => {
    if (filtering && collapsed) filteredCollapsed.delete(id);
    else if (collapsed) expandFolder(id);
    else if (filtering) filteredCollapsed.add(id);
    else view.collapsed.push(id);
    saveView();
    if (event.detail === 0) {
      const next = [
        ...$("note-list").querySelectorAll("[data-folder-id]"),
      ].find((node) => node.dataset.folderId === id);
      next?.querySelector("button")?.focus({ preventScroll: true });
    }
  };
  row.append(toggle);
  const add = document.createElement("button");
  add.type = "button";
  add.className = "folder-action";
  add.title = `New note in ${title}`;
  add.setAttribute("aria-label", add.title);
  add.append(icon("compose"));
  add.onclick = () => newNote(id);
  row.append(add);
  if (id) {
    const folder = { id, title };
    const more = document.createElement("button");
    more.type = "button";
    more.className = "folder-action";
    more.title = `Folder actions for ${title}`;
    more.setAttribute("aria-label", more.title);
    more.setAttribute("aria-haspopup", "menu");
    more.append(icon("more"));
    const actions = {
      onCreate: () => newNote(id),
      onRename: () => editFolder(folder),
      onRemove: () => removeFolder(folder),
    };
    more.onclick = () => showFolderMenu(more, actions);
    row.oncontextmenu = (event) => {
      event.preventDefault();
      showFolderMenu(event, actions);
    };
    row.append(more);
  }
  row.ondragover = (event) => {
    if (!dragging) return;
    event.preventDefault();
    row.classList.add("drop-folder");
    event.dataTransfer.dropEffect = "move";
  };
  row.ondragleave = (event) => {
    if (!row.contains(event.relatedTarget)) row.classList.remove("drop-folder");
  };
  row.ondrop = (event) => {
    if (!dragging) return;
    event.preventDefault();
    fileNotes(new Set([dragging]), id || null);
    dragging = null;
  };
  return row;
}
function render() {
  const list = $("note-list");
  const query = $("search-notes").value;
  const sections = noteSections(notes, availableFolders(), {
    ...view,
    query,
    revealedFolders,
  });
  const filtering = !!(query.trim() || view.from || view.to);
  const fragment = document.createDocumentFragment();
  visibleIds = [];
  for (const section of sections) {
    if (section.id !== undefined) {
      const collapsed = filtering
        ? filteredCollapsed.has(section.id)
        : view.collapsed.includes(section.id);
      fragment.append(folderHeading(section, collapsed, filtering));
      if (collapsed) continue;
    }
    for (const note of section.items) {
      visibleIds.push(note.id);
      fragment.append(noteRow(note, section.items));
    }
  }
  if (!fragment.childElementCount) {
    const empty = document.createElement("p");
    empty.className = "notes-list-empty";
    empty.textContent = notes.some((note) => !note.recoveredFrom)
      ? "No notes match these filters."
      : "No notes yet.";
    fragment.append(empty);
  }
  list.replaceChildren(fragment);
  updateSelectionTools();
}
function noteRow(note, items) {
  const manual = view.sort === "manual";
  const button = document.createElement("button");
  button.type = "button";
  const marked = selection.ids.has(note.id);
  button.className = `note-row${marked ? " selected" : ""}`;
  button.dataset.noteId = note.id;
  button.setAttribute("aria-pressed", String(marked));
  button.toggleAttribute("data-row-selected", selecting && marked);
  button.draggable = manual && !matchMedia("(hover: none)").matches;
  if (manual) button.append(noteGrip(button));
  const title = document.createElement("strong");
  title.textContent = note.title;
  const preview = document.createElement("small");
  preview.textContent =
    note.notes
      .split("\n")
      .slice(1)
      .join(" ")
      .replace(/[#*_`]/g, "")
      .trim() || "Write a note…";
  const dates = document.createElement("span");
  dates.className = "note-dates";
  const created = compactNoteTimestamp(noteTimestamp(note, "created")),
    edited = compactNoteTimestamp(noteTimestamp(note, "edited"));
  const shared = created === edited,
    hasEdit =
      Number.isFinite(note.updatedAt) && note.updatedAt !== note.createdAt;
  const fields = shared
    ? [["created", hasEdit ? "Created and edited" : "Created"]]
    : [
        ["created", "Created"],
        ["edited", "Edited"],
      ];
  for (const [field, label] of fields) {
    const time = document.createElement("time"),
      instant = new Date(noteTimestamp(note, field));
    time.dateTime = instant.toISOString();
    if (field === "edited") {
      const icon = document.createElement("span");
      icon.className = "note-date-icon";
      icon.innerHTML = editedDateIcon;
      time.append(icon);
    }
    time.append(
      document.createTextNode(field === "created" ? created : edited),
    );
    time.title =
      shared && hasEdit
        ? `Created ${instant.toLocaleString()} · Edited ${new Date(note.updatedAt).toLocaleString()}`
        : `${label} ${instant.toLocaleString()}`;
    time.setAttribute("aria-label", time.title);
    dates.append(time);
  }
  const heading = document.createElement("span");
  heading.className = "note-heading";
  heading.append(title, dates);
  button.append(heading, preview);
  const toggle = () => toggleTouchNote(note.id);
  button.ontouchstart = (event) => noteGesture.start(event, toggle);
  button.ontouchmove = noteGesture.move;
  button.ontouchend = noteGesture.end;
  button.ontouchcancel = noteGesture.cancel;
  button.onclick = (event) => {
    if (noteGesture.click(event, selecting, toggle)) return;
    if (selecting) return toggle();
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      selection = selectNotes(selection, visibleIds, note.id, event);
      markSelection();
      return;
    }
    open(note.id);
  };
  button.oncontextmenu = (event) => {
    if (noteGesture.context(event)) return;
    event.preventDefault();
    const ids = selectedIds();
    if (!ids.has(note.id)) {
      ids.clear();
      ids.add(note.id);
    }
    selection = { ids, anchor: note.id };
    markSelection();
    noteMenu(event, ids);
  };
  button.ondragstart = (event) => {
    if (!manual) return;
    dragging = note.id;
    event.dataTransfer.setData("application/x-zenro-note", note.id);
    event.dataTransfer.effectAllowed = "move";
    button.classList.add("dragging");
  };
  button.ondragover = (event) => {
    if (!manual || !dragging || dragging === note.id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    clearDrop();
    button.classList.add(
      event.clientY >
        button.getBoundingClientRect().top + button.offsetHeight / 2
        ? "drop-after"
        : "drop-before",
    );
  };
  button.ondragleave = (event) => {
    if (!button.contains(event.relatedTarget))
      button.classList.remove("drop-before", "drop-after");
  };
  button.ondrop = (event) => {
    event.preventDefault();
    if (!manual || !dragging) return;
    const after =
      event.clientY >
      button.getBoundingClientRect().top + button.offsetHeight / 2;
    reorder(dragging, note.id, after);
    dragging = null;
  };
  button.ondragend = () => {
    dragging = null;
    clearDrop();
    button.classList.remove("dragging");
  };
  button.onkeydown = (event) => {
    if (
      !manual ||
      !event.altKey ||
      !["ArrowUp", "ArrowDown"].includes(event.key)
    )
      return;
    event.preventDefault();
    const index = items.indexOf(note),
      target = items[index + (event.key === "ArrowUp" ? -1 : 1)];
    if (target) {
      reorder(note.id, target.id, event.key === "ArrowDown");
      [...$("note-list").children]
        .find((row) => row.dataset.noteId === note.id)
        ?.focus();
    }
  };
  return button;
}
const phone = matchMedia(
  "(max-width: 720px), (pointer: coarse) and (max-width: 1023px) and (max-height: 520px)",
);
let editorOpen = false;
function showEditor(show) {
  editorOpen = show;
  const mobileOpen = phone.matches && editorOpen;
  $("detail-pane").classList.toggle("mobile-open", mobileOpen);
  $("note-list").closest(".task-pane").inert = mobileOpen;
}
phone.addEventListener("change", () => showEditor(editorOpen));
$("back-to-notes").onclick = () => {
  showEditor(false);
  $("note-list").querySelector(".selected")?.focus({ preventScroll: true });
};
function selectNote(note) {
  selected = note?.id ?? null;
  document.documentElement.dataset.editorItem = selected ?? "";
  selecting = false;
  selection = { ids: new Set(selected ? [selected] : []), anchor: selected };
}
function open(id, show = true) {
  const note = notes.find((item) => item.id === id && !item.recoveredFrom);
  selectNote(note);
  showEditor(show && Boolean(note));
  render();
  loading = true;
  editor.setMarkdown(note?.notes.trim() ? noteDocument(note.notes) : "# ");
  loading = false;
  count();
  updateButton();
}
function focusEmptyTitle() {
  // New notes already contain the invisible "# " marker in the editor document.
  const start = editor.getMarkdown().startsWith("# ") ? 2 : 0;
  editor.setSelection(start, start);
  editor.focus();
}
$("editor-mount").addEventListener(
  "pointerdown",
  (event) => {
    if (
      current()?.notes.trim() ||
      event.target.closest(".editor-toolbar, [popover]")
    )
      return;
    event.preventDefault();
    focusEmptyTitle();
  },
  true,
);
const historyButton = document.createElement("button");
historyButton.type = "button";
historyButton.title = "Version history";
historyButton.setAttribute("aria-label", "Version history");
historyButton.innerHTML =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2"/></svg>';
$("delete-note").before(historyButton);
historyButton.onclick = () => {
  const note = current();
  if (!note?.recoveredVersions?.length) return;
  const dialog = document.createElement("dialog");
  dialog.className = "note-version-history";
  const heading = document.createElement("h3");
  heading.textContent = "Version history";
  const close = document.createElement("button");
  close.textContent = "Close";
  close.onclick = () => dialog.close();
  dialog.append(heading, close);
  for (const version of note.recoveredVersions) {
    const row = document.createElement("section");
    const date = document.createElement("div");
    date.textContent = new Date(
      version.updatedAt || version.createdAt || 0,
    ).toLocaleString();
    const preview = document.createElement("pre");
    preview.textContent = version.notes || version.title || "";
    const restore = document.createElement("button");
    restore.textContent = "Restore";
    restore.onclick = () => {
      const live = notes.find((item) => item.id === note.id);
      if (!live) return dialog.close();
      const { recoveredVersions, ...snapshot } = live;
      live.recoveredVersions = [...(recoveredVersions || []), snapshot];
      live.notes = version.notes || "";
      live.title = noteTitle(live.notes);
      live.updatedAt = Date.now();
      notes = consolidateRecoveryCopies(notes);
      save();
      open(live.id);
      dialog.close();
    };
    row.append(date, preview, restore);
    dialog.append(row);
  }
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.onclick = (event) => {
    if (
      event.target === dialog &&
      (event.clientX < dialog.getBoundingClientRect().left ||
        event.clientX > dialog.getBoundingClientRect().right ||
        event.clientY < dialog.getBoundingClientRect().top ||
        event.clientY > dialog.getBoundingClientRect().bottom)
    )
      dialog.close();
  };
  document.body.append(dialog);
  dialog.showModal();
};
function updateButton() {
  historyButton.hidden = !current()?.recoveredVersions?.length;
  const button = $("add-to-tasks"),
    busy = converting.has(selected);
  $("delete-note").disabled = !selected;
  button.disabled = !selected || busy;
  button.title = busy ? "Reading note..." : "Add to tasks";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-busy", String(busy));
}
editor.on("change", () => {
  if (loading) return;
  const text = noteDocument(editor.getMarkdown());
  let note = current();
  // Startup is an unsaved draft. Create its record on the first real edit,
  // without resetting the live editor, caret, or undo history.
  if (!note) {
    if (!text) return;
    note = insertNote();
    selectNote(note);
    updateButton();
  }
  note.notes = text;
  note.title = noteTitle(note.notes);
  note.updatedAt = Date.now();
  save();
  render();
  count();
});
$("new-note").prepend(icon("compose"));
$("new-note").onclick = () => newNote();
$("new-folder").onclick = () => editFolder(null);
function insertNote(folderId) {
  notes = manualNotes(notes).map((note, noteOrder) => ({ ...note, noteOrder }));
  const note = {
    id: crypto.randomUUID(),
    title: "Untitled note",
    notes: "",
    createdAt: Date.now(),
    completedAt: null,
    noteOrder: -1,
    ...(folderId ? { noteFolderId: folderId } : {}),
  };
  notes.unshift(note);
  expandFolder(folderId || "");
  persistView();
  return note;
}
function newNote(folderId) {
  const note = insertNote(folderId);
  save();
  open(note.id);
  if (!phone.matches)
    $("note-list")
      .querySelector(".selected")
      ?.scrollIntoView({ block: "nearest" });
  focusEmptyTitle();
}
$("search-notes").oninput = () => {
  resetFilteredFolders();
  render();
};
filter.onclick = () => {
  view.expanded = !view.expanded;
  saveView();
};
$("clear-date-filter").onclick = () => {
  resetFilteredFolders();
  view.from = "";
  view.to = "";
  $("notes-date-from").value = "";
  $("notes-date-to").value = "";
  saveView();
};
$("delete-note").onclick = () => {
  const note = current();
  if (!note) return;
  notes = notes.filter((item) => item.id !== note.id);
  save();
  open(
    document.documentElement.hasAttribute("data-home-editor")
      ? null
      : (manualNotes(notes).find((note) => !note.recoveredFrom)?.id ?? null),
    false,
  );
  notice("Note deleted.");
  const undo = document.createElement("button");
  undo.textContent = " Undo";
  undo.onclick = () => {
    notes.unshift(note);
    save();
    open(note.id);
    $("notes-notice").hidden = true;
  };
  $("notes-notice").append(undo);
};
async function addTask(note, task) {
  const result = await host.addTask(note, task);
  const source = notes.find((item) => item.id === note.id);
  if (source) {
    source.linkedTaskId = task.id;
    save();
  }
  if (pendingTask?.note.id === note.id) {
    pendingTask = null;
    $("time-prompt").hidden = true;
  }
  notice(
    result.existing ? "This note is already in Tasks." : "Added to Tasks.",
  );
  host
    .calendar(task.id)
    .catch((error) => notice(`Task added. Calendar: ${error.message}`));
}
$("add-to-tasks").onclick = async () => {
  const note = current();
  if (!note) return;
  if (!note.notes.trim()) {
    notice("Write a note first.");
    return;
  }
  if (note.linkedTaskId) {
    notice("This note is already in Tasks.");
    return;
  }
  if (pendingTask?.note.id === note.id) {
    $("time-prompt").hidden = false;
    return;
  }
  const snapshot = structuredClone(note);
  converting.add(note.id);
  updateButton();
  try {
    const analysis = await StillOpenRouter.detect(snapshot.notes, Date.now(), {
      summarize: true,
    });
    const task = taskFromNote(snapshot, analysis);
    if (task.deadline) {
      await addTask(snapshot, task);
    } else {
      pendingTask = { note: snapshot, task };
      $("pending-task-title").textContent = task.title;
      $("task-date").value = "";
      $("task-time").value = "";
      $("time-error").textContent = "";
      $("time-prompt").hidden = false;
      $("notes-notice").hidden = true;
    }
  } catch (error) {
    notice(error.message);
  } finally {
    converting.delete(note.id);
    updateButton();
  }
};
$("dismiss-time").onclick = () => {
  pendingTask = null;
  $("time-prompt").hidden = true;
};
$("confirm-task-time").onclick = async () => {
  if (!pendingTask) return;
  const pending = pendingTask,
    date = $("task-date").value,
    time = $("task-time").value;
  const local = `${date}T${time || "00:00"}:00`,
    instant = new Date(local);
  if (!date || !Number.isFinite(instant.getTime())) {
    $("time-error").textContent = "Choose a valid date.";
    return;
  }
  const task = structuredClone(pending.task),
    end = new Date(instant.getTime() + (time ? 15 * 60_000 : 0));
  if (!time) end.setDate(instant.getDate() + 1);
  const localString = (date) => StillDeadlines.localString(date);
  task.deadline = {
    at: instant.getTime(),
    kind: "calendar",
    local,
    expression: local,
    key: `calendar:${local}`,
    anchor: Date.now(),
    source: "manual",
  };
  task.aiEvidence.manualTime = true;
  Object.assign(task.aiEvidence.arguments, {
    calendar_kind: "deadline",
    calendar_explicit_time: !!time,
    calendar_title: task.title,
    calendar_start_local: local,
    calendar_end_local: localString(end),
  });
  $("confirm-task-time").disabled = true;
  try {
    await addTask(pending.note, task);
  } catch (error) {
    $("time-error").textContent = error.message;
  } finally {
    $("confirm-task-time").disabled = false;
  }
};
let requestedNote = null;
function revealRequestedNote() {
  if (
    !requestedNote ||
    !notes.some((n) => n.id === requestedNote && !n.recoveredFrom)
  )
    return false;
  if (requestedNote === selected) showEditor(true);
  else open(requestedNote);
  requestedNote = null;
  return true;
}
window.addEventListener("onea2o-open-note", (event) => {
  requestedNote = event.detail;
  revealRequestedNote();
});
window.addEventListener("zenro-notes-merge", (event) => {
  const previous = current();
  const merged = consolidateRecoveryCopies(event.detail);
  notes = merged.filter((item) => !isNoteFolder(item));
  folders = merged.filter(isNoteFolder);
  if (revealRequestedNote()) return;
  render();
  updateButton();
  if (!selected) return;
  const next = current();
  if (!next)
    open(
      manualNotes(notes).find((note) => !note.recoveredFrom)?.id ?? null,
      false,
    );
  else if (previous?.notes !== next.notes) open(next.id, editorOpen);
});
function exitSelection(event) {
  if (!selecting || document.querySelector("dialog[open], :popover-open"))
    return;
  event.preventDefault();
  cancelSelection();
}
window.addEventListener("1a2o:back", (event) => {
  if (!event.defaultPrevented) exitSelection(event);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (
      document.documentElement.hasAttribute("data-home-editor") &&
      !event.defaultPrevented &&
      !document.querySelector("dialog[open], :popover-open")
    ) {
      parent.postMessage(
        { channel: "inbox-todo", type: "back" },
        location.origin,
      );
      return;
    }
    return exitSelection(event);
  }
  if (
    event.key !== "Tab" ||
    event.defaultPrevented ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.target.closest(
      "input,textarea,select,[contenteditable],dialog,[popover]",
    )
  )
    return;
  event.preventDefault();
  parent.postMessage(
    { channel: "inbox-todo", type: "navigate", shiftKey: event.shiftKey },
    location.origin,
  );
});
if (JSON.stringify(initialItems) !== JSON.stringify(initialNotes)) save();
open(null);
if (!phone.matches && document.activeElement === document.body)
  focusEmptyTitle();
