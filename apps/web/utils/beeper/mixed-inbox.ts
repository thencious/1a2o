import type { ChatListResponse } from "@beeper/desktop-api/resources/chats/chats";
import type { Account } from "@beeper/desktop-api/resources/accounts/accounts";
import { SafeError } from "@/utils/error";
import { chat, type Room } from "@/utils/native-messages/events";

export function isDirectRoom(id: string) {
  return /^![^:\s]+:messaging\.localhost$/.test(id);
}
type DeskPage = {
  items: ChatListResponse[];
  hasMore: boolean;
  oldestCursor: string | null;
};
type Position = { desktop?: string | null; after?: string; direct?: string };

// Compare provider identifiers only within the same WhatsApp login. A display
// name, a group membership list or a matching message is not a chat identity.
function directIdentity(room: Room) {
  if (room.key !== "whatsapp" || room.type !== "single") return;
  const jid = /^(\d+)@(lid|s\.whatsapp\.net)$/.exec(room.remoteId ?? "");
  if (jid)
    return room.account + ":" + (jid[2] === "lid" ? "lid-" : "") + jid[1];
}
function desktopIdentity(chat: ChatListResponse, logins: Map<string, string>) {
  const login = logins.get(chat.accountID);
  if (!login || chat.type !== "single" || chat.participants.hasMore) return;
  const contacts = chat.participants.items.filter(
    (p) => !p.isSelf && !p.isNetworkBot,
  );
  if (contacts.length !== 1) return;
  const identity = /^@whatsapp_((?:lid-)?\d+):/.exec(contacts[0].id);
  if (identity) return login + ":" + identity[1];
}
function position(cursor?: string): Position {
  if (!cursor) return {};
  try {
    if (!cursor.startsWith("mixed.")) throw Error();
    const value = JSON.parse(
      Buffer.from(cursor.slice(6), "base64url").toString(),
    );
    for (const key of Object.keys(value)) {
      if (!["desktop", "after", "direct"].includes(key)) throw Error();
      if (value[key] !== null && typeof value[key] !== "string") throw Error();
    }
    return value;
  } catch {
    throw new SafeError("The conversation list changed. Refresh Messages.");
  }
}
export async function mixedChatPage(
  cursor: string | undefined,
  limit: number,
  readRooms: () => Promise<Map<string, Room>>,
  readDesktop: (cursor?: string) => Promise<DeskPage>,
  accounts: Account[],
) {
  const pos = position(cursor);
  const [local, desktop] = await Promise.allSettled([
    readRooms(),
    pos.desktop === null ? Promise.resolve(null) : readDesktop(pos.desktop),
  ]);
  if (
    local.status === "rejected" &&
    (desktop.status === "rejected" || !desktop.value)
  )
    throw local.reason;
  if (cursor && desktop.status === "rejected" && pos.desktop !== null)
    throw desktop.reason;
  if (cursor && pos.direct && local.status === "rejected") throw local.reason;
  const sorted = [
    ...(local.status === "fulfilled" ? local.value.values() : []),
  ].sort(
    (a, b) =>
      (b.latest?.origin_server_ts ?? 0) - (a.latest?.origin_server_ts ?? 0) ||
      a.id.localeCompare(b.id),
  );
  const linked = new Set(
    accounts
      .filter(
        (a) =>
          a.accountID === a.bridge.id + "/" + a.loginID &&
          a.status === "connected",
      )
      .map((a) => a.accountID),
  );
  const directIds = new Set(
    sorted
      .filter((r) => r.latest && linked.has(r.account))
      .map(directIdentity)
      .filter(Boolean),
  );
  const desktopLogins = new Map(
    accounts
      .filter(
        (a) =>
          a.network?.toLowerCase() === "whatsapp" &&
          a.accountID !== a.bridge.id + "/" + a.loginID &&
          a.loginID,
      )
      .map((a) => [a.accountID, "whatsapp/" + a.loginID]),
  );
  const page = desktop.status === "fulfilled" ? desktop.value : null;
  let n = pos.direct ? sorted.findIndex((r) => r.id === pos.direct) + 1 : 0;
  let b =
    pos.after && page ? page.items.findIndex((c) => c.id === pos.after) + 1 : 0;
  if ((pos.direct && !n) || (pos.after && !b))
    throw new SafeError("The conversation list changed. Refresh Messages.");
  const items: ChatListResponse[] = [];
  while (items.length < limit) {
    const legacy = page?.items[b];
    if (!legacy && page?.hasMore) break; // The next desktop page may precede the next direct chat.
    if (legacy && directIds.has(desktopIdentity(legacy, desktopLogins))) {
      b++;
      continue;
    }
    const direct = sorted[n];
    if (!legacy && !direct) break;
    if (
      direct &&
      (!legacy ||
        (direct.latest?.origin_server_ts ?? 0) >=
          (Date.parse(legacy.lastActivity ?? "") || 0))
    ) {
      items.push(chat(direct));
      n++;
    } else if (legacy) {
      items.push(legacy);
      b++;
    }
  }
  const next: Position = {
    direct: n ? sorted[n - 1].id : undefined,
    desktop: null,
  };
  if (page && b < page.items.length) {
    next.desktop = pos.desktop;
    next.after = b ? page.items[b - 1].id : undefined;
  } else if (page?.hasMore) {
    if (!page.oldestCursor || page.oldestCursor === pos.desktop)
      throw new SafeError("Conversation pagination did not advance.");
    next.desktop = page.oldestCursor;
  }
  const hasMore = n < sorted.length || next.desktop !== null;
  return {
    items,
    hasMore,
    oldestCursor: hasMore
      ? "mixed." + Buffer.from(JSON.stringify(next)).toString("base64url")
      : null,
  };
}
