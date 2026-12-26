export function noteTimestamp(note, field) {
  return field === "edited" && Number.isFinite(note.updatedAt)
    ? note.updatedAt
    : note.createdAt;
}

export function compactNoteTimestamp(timestamp, now = Date.now()) {
  const recent = now - timestamp <= 86_400_000;
  return new Intl.DateTimeFormat(
    undefined,
    recent
      ? { hour: "numeric", minute: "2-digit" }
      : {
          month: "short",
          day: "numeric",
          ...(new Date(timestamp).getFullYear() === new Date(now).getFullYear()
            ? {}
            : { year: "numeric" }),
        },
  ).format(new Date(timestamp));
}

export function manualNotes(notes) {
  const ranked = notes.some((note) => Number.isFinite(note.noteOrder));
  return notes
    .map((note, index) => ({
      note,
      rank: Number.isFinite(note.noteOrder)
        ? note.noteOrder
        : ranked
          ? -Number.MAX_SAFE_INTEGER + index
          : index,
    }))
    .sort((a, b) => a.rank - b.rank)
    .map((item) => item.note);
}

export function visibleNotes(
  notes,
  {
    query = "",
    sort = "manual",
    dateField = "created",
    from = "",
    to = "",
  } = {},
) {
  const start = from ? new Date(from).getTime() : Number.NaN;
  const end = to ? new Date(to).getTime() + 59_999 : Number.NaN;
  const search = query.trim().toLocaleLowerCase();
  const items = manualNotes(notes).filter((note) => {
    if (note.recoveredFrom) return false;
    const timestamp = noteTimestamp(note, dateField);
    return (
      `${note.title} ${note.notes}`.toLocaleLowerCase().includes(search) &&
      (!Number.isFinite(start) || timestamp >= start) &&
      (!Number.isFinite(end) || timestamp <= end)
    );
  });
  if (sort !== "manual") {
    const [field, direction] = sort.split("-");
    items.sort(
      (a, b) =>
        (noteTimestamp(a, field) - noteTimestamp(b, field)) *
        (direction === "asc" ? 1 : -1),
    );
  }
  return items;
}

export function moveNote(notes, id, targetId, after = false) {
  const ordered = manualNotes(notes);
  const source = ordered.findIndex((note) => note.id === id);
  if (
    id === targetId ||
    source < 0 ||
    !ordered.some((note) => note.id === targetId)
  )
    return notes;
  const [item] = ordered.splice(source, 1);
  const target = ordered.findIndex((note) => note.id === targetId);
  ordered.splice(target + (after ? 1 : 0), 0, item);
  return ordered.map((note, noteOrder) => ({ ...note, noteOrder }));
}

export function noteSections(notes, folders, view) {
  const items = visibleNotes(notes, view);
  if (!view.groupByFolder || !folders.length) return [{ items }];
  const groups = new Map(
    folders.map(({ id, title }) => [id, { id, title, items: [] }]),
  );
  const unfiled = { id: "", title: "Unfiled", items: [] };
  for (const item of items) {
    // A note moved just as another client removed the folder is still accessible.
    (groups.get(item.noteFolderId) || unfiled).items.push(item);
  }
  const filtering = view.query?.trim() || view.from || view.to;
  const sections = [...groups.values()]
    .filter(
      (section) =>
        !filtering ||
        section.items.length ||
        view.revealedFolders?.has(section.id),
    )
    .sort((a, b) =>
      a.title.localeCompare(b.title, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    );
  if (unfiled.items.length) sections.push(unfiled);
  return sections;
}

export function assignFolder(notes, ids, folderId) {
  return notes.map((note) => {
    if (!ids.has(note.id)) return note;
    if (folderId) return { ...note, noteFolderId: folderId };
    const { noteFolderId, ...unfiled } = note;
    return unfiled;
  });
}

export function selectNotes(selection, visible, id, event) {
  const toggle = event.ctrlKey || event.metaKey;
  const ids = new Set(
    toggle ? visible.filter((key) => selection.ids.has(key)) : [],
  );
  const anchor = visible.indexOf(selection.anchor);
  if (event.shiftKey && anchor >= 0) {
    const end = visible.indexOf(id);
    for (const key of visible.slice(
      Math.min(anchor, end),
      Math.max(anchor, end) + 1,
    ))
      ids.add(key);
    return { ids, anchor: selection.anchor };
  }
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { ids, anchor: id };
}
