export function timeline(items, event) {
  if (event.type === "history") return event.older ? items : [];
  if (event.type === "loaded") return items;
  const delta = event.type === "delta";
  const id = delta ? event.id : event.message.id;
  const index = items.findIndex((item) => item.id === id);
  const previous = items[index];
  if (delta && previous?.final) return items;
  const next = delta
    ? { id, role: "assistant", text: (previous?.text ?? "") + event.text }
    : { ...event.message, final: true };
  if (index === -1) return [...items, next];
  const updated = items.slice();
  updated[index] = next;
  return updated;
}

export function prepend(older, current) {
  const seen = new Set(current.map((item) => item.id));
  return [...older.filter((item) => !seen.has(item.id)), ...current];
}
