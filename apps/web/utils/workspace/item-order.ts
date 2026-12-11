export function parseSavedOrder(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value) && value.every((id) => typeof id === "string")
      ? [...new Set(value)]
      : [];
  } catch {
    return [];
  }
}

export function applySavedOrder<T extends { id: string }>(
  items: T[],
  saved: string[],
): T[] {
  const remaining = new Map(items.map((item) => [item.id, item]));
  const result: T[] = [];
  for (const id of saved) {
    const item = remaining.get(id);
    if (item) {
      result.push(item);
      remaining.delete(id);
    }
  }
  return [...result, ...remaining.values()];
}

export function moveItem(
  ids: string[],
  source: string,
  target: string,
  side?: "before" | "after",
): string[] {
  const from = ids.indexOf(source);
  const to = ids.indexOf(target);
  if (from < 0 || to < 0 || from === to) return ids;
  const position = side ?? (from < to ? "after" : "before");
  const remaining = [...ids];
  remaining.splice(from, 1);
  remaining.splice(
    remaining.indexOf(target) + Number(position === "after"),
    0,
    source,
  );
  return remaining;
}
