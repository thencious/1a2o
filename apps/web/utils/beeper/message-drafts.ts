import type { Conversation } from "./types";

export const messageDraftPrefix = "inbox-zero-message-draft:";
const updatedPrefix = "inbox-zero-message-draft-updated:";
export const messageDraftEvent = "1a2o-message-drafts-changed";
export type MessageDraft = { text: string; updatedAt: number };

export function readMessageDrafts(
  storage: Storage,
): Record<string, MessageDraft> {
  const result: Record<string, MessageDraft> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(messageDraftPrefix)) continue;
    const id = key.slice(messageDraftPrefix.length);
    const draft = readMessageDraft(storage, id);
    if (draft) result[id] = draft;
  }
  return result;
}

export function readMessageDraft(
  storage: Storage,
  id: string,
): MessageDraft | undefined {
  const text = storage.getItem(messageDraftPrefix + id) || "";
  if (!text.trim()) return;
  const at = Number(storage.getItem(updatedPrefix + id));
  return { text, updatedAt: Number.isFinite(at) && at > 0 ? at : 0 };
}

export function draftIdFromStorageKey(key: string) {
  for (const prefix of [messageDraftPrefix, updatedPrefix]) {
    if (key.startsWith(prefix)) return key.slice(prefix.length);
  }
}

export function saveMessageDraft(
  storage: Storage,
  id: string,
  text: string,
  now = Date.now(),
) {
  const key = messageDraftPrefix + id;
  if ((storage.getItem(key) || "") === text) return false;
  if (text) {
    storage.setItem(key, text);
    storage.setItem(updatedPrefix + id, String(now));
  } else {
    storage.removeItem(key);
    storage.removeItem(updatedPrefix + id);
  }
  return true;
}

export function conversationsWithDrafts(
  items: Conversation[],
  drafts: Record<string, MessageDraft>,
  suggestions: {
    domain: string;
    target: string;
    text: string;
    at: number;
  }[] = [],
) {
  const proposed = new Map<string, MessageDraft>();
  for (const row of suggestions) {
    if (row.domain !== "messages" || !row.text.trim()) continue;
    const previous = proposed.get(row.target);
    if (!previous || row.at > previous.updatedAt)
      proposed.set(row.target, { text: row.text, updatedAt: row.at });
  }
  return items
    .map((item) => {
      const candidates = (item.members ?? [item])
        .flatMap((c) => proposed.get(c.id) ?? [])
        .sort((a, b) => b.updatedAt - a.updatedAt);
      const draft = drafts[item.id] ?? candidates[0];
      const messageTime = Date.parse(item.time) || 0;
      return {
        ...item,
        draft,
        preview: draft?.text.replace(/\s+/g, " ").trim() || item.preview,
        time:
          draft && draft.updatedAt > messageTime
            ? new Date(draft.updatedAt).toISOString()
            : item.time,
      };
    })
    .sort(
      (a, b) =>
        (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0) ||
        a.id.localeCompare(b.id),
    );
}
