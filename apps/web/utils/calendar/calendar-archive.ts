// Older month views saved unchecked IDs under the "visible" key. Read them
// only when initializing the account's persistent calendar preferences.
export function previouslyHiddenCalendarIds(): Set<string> {
  try {
    const raw = localStorage.getItem("inbox-zero-visible-calendars");
    if (!raw) return new Set();
    const ids: unknown = JSON.parse(raw);
    if (Array.isArray(ids) && ids.every((id) => typeof id === "string"))
      return new Set(ids);
  } catch {
    // Unavailable browser storage should not hide any new calendars.
  }
  return new Set();
}
