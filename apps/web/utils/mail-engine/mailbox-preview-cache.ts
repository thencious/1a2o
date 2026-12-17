import {
  canonicalizeQuery,
  mailboxViewSchema,
  mailboxCountsViewSchema,
  type MailboxCountsView,
  type ConversationQuery,
  type MailboxView,
} from "@inboxzero/mail-core/queries";
import { clearConversationPreviews } from "./conversation-view-cache";

const PREFIX = "inbox-zero:mail-preview:v1:";
const COUNT_PREFIX = "inbox-zero:mail-tag-counts:v1:";
const SIDEBAR_PREFIX = "1a2o:sidebar-counts:v1:";
const sidebarCounts = new Map<string, MailboxCountsView>();
const MAX_ENTRIES = 8;
const MAX_ROWS = 50;
const MAX_BYTES = 250_000;
const parsed = new Map<string, { raw: string; view: MailboxView }>();
const listeners = new Set<() => void>();
const blockedAccounts = new Set<string>();
let blocked = false;

export function readMailboxPreview(
  query: ConversationQuery,
): MailboxView | null {
  if (typeof window === "undefined" || isBlocked(query)) return null;
  const key = PREFIX + canonicalizeQuery(query);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const previous = parsed.get(key);
    if (previous?.raw === raw) return previous.view;
    const result = mailboxViewSchema.safeParse(JSON.parse(raw));
    if (
      !result.success ||
      result.data.conversations.some(
        (row) => !query.accountIds.includes(row.key.accountId),
      )
    )
      return null;
    parsed.set(key, { raw, view: result.data });
    return result.data;
  } catch {
    return null;
  }
}

export function saveMailboxPreview(
  query: ConversationQuery,
  view: MailboxView,
) {
  if (typeof window === "undefined" || isBlocked(query)) return;
  try {
    const key = PREFIX + canonicalizeQuery(query);
    const preview = {
      ...view,
      conversations: view.conversations.slice(0, MAX_ROWS),
      nextPage: null,
    };
    let raw = JSON.stringify(preview);
    while (raw.length > MAX_BYTES && preview.conversations.length > 1) {
      preview.conversations.pop();
      raw = JSON.stringify(preview);
    }
    if (raw.length > MAX_BYTES) return;
    if (window.localStorage.getItem(key) === raw) return;
    window.localStorage.removeItem(key);
    window.localStorage.setItem(key, raw);
    const keys = previewKeys();
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) {
      window.localStorage.removeItem(old);
      parsed.delete(old);
    }
    for (const listener of listeners) listener();
  } catch {
    // A full or unavailable cache must not prevent live mail from loading.
  }
}

export function subscribeMailboxPreviews(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(PREFIX)) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function clearMailboxPreviews(accountId?: string) {
  clearConversationPreviews(accountId);
  if (accountId) blockedAccounts.add(accountId);
  else blocked = true;
  parsed.clear();
  sidebarCounts.clear();
  if (typeof window === "undefined") return;
  try {
    for (const prefix of [PREFIX, COUNT_PREFIX, SIDEBAR_PREFIX]) {
      for (const key of previewKeys(prefix)) {
        const query = JSON.parse(key.slice(prefix.length)) as ConversationQuery;
        if (!accountId || query.accountIds.includes(accountId))
          window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Logout and mailbox removal must continue when storage is unavailable.
  }
  for (const listener of listeners) listener();
}

function isBlocked(query: Pick<ConversationQuery, "accountIds">) {
  return blocked || query.accountIds.some((id) => blockedAccounts.has(id));
}

// Both sidebar instances use the same preview. Only system-folder numbers
// are stored, never custom label names or draft message identifiers.
export function readSidebarCountPreview(accountIds: string[]) {
  if (
    typeof window === "undefined" ||
    !accountIds.length ||
    isBlocked({ accountIds })
  )
    return;
  const key = sidebarCountKey(accountIds);
  const current = sidebarCounts.get(key);
  if (current) return current;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) return mailboxCountsViewSchema.parse(JSON.parse(raw));
  } catch {
    // Fall through to the live observer if storage is unavailable or corrupt.
  }
}

export function saveSidebarCountPreview(
  accountIds: string[],
  view: MailboxCountsView,
) {
  if (
    typeof window === "undefined" ||
    !accountIds.length ||
    isBlocked({ accountIds })
  )
    return;
  const key = sidebarCountKey(accountIds);
  sidebarCounts.delete(key);
  sidebarCounts.set(key, view);
  if (sidebarCounts.size > MAX_ENTRIES) {
    const oldest = sidebarCounts.keys().next().value;
    if (oldest) sidebarCounts.delete(oldest);
  }
  try {
    const raw = JSON.stringify(view);
    if (window.localStorage.getItem(key) === raw) return;
    window.localStorage.setItem(key, raw);
    const keys = previewKeys(SIDEBAR_PREFIX);
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) {
      window.localStorage.removeItem(old);
    }
  } catch {
    // Keep the in-memory snapshot even when browser storage is full.
  }
}

function sidebarCountKey(accountIds: string[]) {
  return (
    SIDEBAR_PREFIX + JSON.stringify({ accountIds: [...accountIds].sort() })
  );
}

export function readTagCountPreview(identity: string): Map<string, number> {
  try {
    if (typeof window === "undefined" || blocked) return new Map();
    const query = JSON.parse(identity) as { accountIds: string[] };
    if (query.accountIds.some((id) => blockedAccounts.has(id)))
      return new Map();
    const entries = JSON.parse(
      window.localStorage.getItem(COUNT_PREFIX + identity) ??
        window.localStorage.getItem(PREFIX + identity) ??
        "[]",
    ) as unknown;
    if (
      !Array.isArray(entries) ||
      !entries.every(
        (entry) =>
          Array.isArray(entry) &&
          typeof entry[0] === "string" &&
          Number.isSafeInteger(entry[1]) &&
          entry[1] >= 0,
      )
    )
      return new Map();
    return new Map(entries);
  } catch {
    return new Map();
  }
}

export function saveTagCountPreview(
  identity: string,
  counts: Map<string, number>,
) {
  try {
    if (typeof window === "undefined" || blocked) return;
    const query = JSON.parse(identity) as { accountIds: string[] };
    if (query.accountIds.some((id) => blockedAccounts.has(id))) return;
    const raw = JSON.stringify([...counts]);
    if (raw.length > MAX_BYTES) return;
    const key = COUNT_PREFIX + identity;
    window.localStorage.removeItem(PREFIX + identity);
    window.localStorage.removeItem(key);
    window.localStorage.setItem(key, raw);
    const keys = previewKeys(COUNT_PREFIX);
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) {
      window.localStorage.removeItem(old);
      parsed.delete(old);
    }
  } catch {
    /* Counts remain available in memory if storage is full. */
  }
}

function previewKeys(prefix = PREFIX) {
  return Object.keys(window.localStorage).filter((key) =>
    key.startsWith(prefix),
  );
}
