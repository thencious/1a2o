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
): (Conversation & { draft?: MessageDraft })[] {
  const proposed = new Map<string, MessageDraft>();
  for (const row of suggestions) {
    if (row.domain !== "messages" || !row.text.trim()) continue;
    const previous = proposed.get(row.target);
    if (!previous || row.at > previous.updatedAt)
      proposed.set(row.target, { text: row.text, updatedAt: row.at });
  }
  return items
    .map((item) => {
      let draft: MessageDraft | undefined = drafts[item.id];
      if (!draft && proposed.size) {
        for (const member of item.members ?? [item]) {
          const suggestion = proposed.get(member.id);
          if (suggestion && (!draft || suggestion.updatedAt > draft.updatedAt))
            draft = suggestion;
        }
      }
      // Preserve identity so editing a draft cannot invalidate every other row.
      if (!draft) return item;
      return {
        ...item,
        draft,
        preview: draft.text.replace(/\s+/g, " ").trim() || item.preview,
        time:
          draft.updatedAt > (Date.parse(item.time) || 0)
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
