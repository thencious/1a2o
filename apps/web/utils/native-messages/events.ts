import type {
  Message,
  ChatCapabilities,
  User,
} from "@beeper/desktop-api/resources/shared";
import type { ChatListResponse } from "@beeper/desktop-api/resources/chats/chats";

export interface EventContent {
  body?: string;
  msgtype?: string;
  filename?: string;
  url?: string;
  info?: { mimetype?: string };
  formatted_body?: string;
  membership?: string;
  displayname?: string;
  name?: string;
  bridgebot?: string;
  channel?: { id: string; displayname?: string; "fi.mau.receiver"?: string };
  "com.beeper.room_type.v2"?: string;
  "com.beeper.room_type"?: string;
  "m.relates_to"?: {
    event_id?: string;
    rel_type?: string;
    key?: string;
    "m.in_reply_to"?: { event_id: string };
  };
  "m.new_content"?: EventContent;
  status?: string;
  redacts?: string;
}
export interface MatrixEvent {
  event_id: string;
  sender: string;
  type: string;
  origin_server_ts: number;
  content: EventContent;
  state_key?: string;
  redacts?: string;
  unsigned?: {
    transaction_id?: string;
    redacted_because?: unknown;
    "m.relations"?: { "m.replace"?: MatrixEvent };
  };
}
export interface Room {
  id: string;
  key: string;
  account: string;
  network: string;
  remoteId?: string;
  title: string;
  type: "single" | "group";
  members: Map<string, User>;
  caps: ChatCapabilities;
  unread: number;
  muted: boolean;
  receipts: Map<string, string>;
  recent: Map<string, MatrixEvent>;
  latest?: MatrixEvent;
}
export const self = "@owner:messaging.localhost";
export const escapeHtml = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function chat(room: Room): ChatListResponse {
  const people = [...room.members.values()];
  const latest = room.latest;
  return {
    id: room.id,
    title: room.title,
    network: room.network,
    accountID: room.account,
    type: room.type,
    unreadCount: room.unread,
    isMuted: room.muted,
    participants: { items: people, hasMore: false, total: people.length },
    capabilities: room.caps,
    ...(latest
      ? {
          preview: message(room, latest),
          lastActivity: new Date(latest.origin_server_ts).toISOString(),
        }
      : {}),
  };
}
export function visible(event: MatrixEvent) {
  return (
    event.type === "m.room.message" &&
    event.content["m.relates_to"]?.rel_type !== "m.replace"
  );
}
export function message(
  room: Room,
  evt: MatrixEvent,
): Message & { transactionId?: string } {
  const recent = [...room.recent.values()];
  const relations = recent.filter(
    (e) =>
      e.content["m.relates_to"]?.event_id === evt.event_id &&
      !e.unsigned?.redacted_because,
  );
  const removed = new Set(
    recent
      .filter((e) => e.type === "m.room.redaction")
      .map((e) => e.redacts ?? e.content.redacts),
  );
  const edited = [...relations, evt.unsigned?.["m.relations"]?.["m.replace"]]
    .filter((e): e is MatrixEvent =>
      Boolean(
        e &&
          e.type === "m.room.message" &&
          e.sender === evt.sender &&
          e.content["m.relates_to"]?.rel_type === "m.replace" &&
          !removed.has(e.event_id),
      ),
    )
    .sort((a, b) => b.origin_server_ts - a.origin_server_ts)[0];
  const c = edited?.content["m.new_content"] ?? evt.content;
  const timestamp = new Date(evt.origin_server_ts).toISOString();
  const outgoing =
    evt.sender === self || room.members.get(evt.sender)?.isSelf === true;
  const status = relations
    .filter(
      (e) =>
        e.type === "com.beeper.message_send_status" &&
        e.sender === "@" + room.key + "bot:messaging.localhost",
    )
    .sort((a, b) => b.origin_server_ts - a.origin_server_ts)[0]?.content.status;
  const seen = Object.fromEntries(
    [...(room.caps.readReceipts ? room.receipts : [])]
      .filter(
        ([id, target]) =>
          id !== self &&
          !room.members.get(id)?.isSelf &&
          id.startsWith("@" + room.key + "_") &&
          (target === evt.event_id ||
            (room.recent.get(target)?.origin_server_ts ?? 0) >
              evt.origin_server_ts),
      )
      .map(([id]) => [id, true]),
  );
  const media = Boolean(c.url?.startsWith("mxc://"));
  const name = c.filename ?? c.body ?? "Attachment";
  return {
    id: evt.event_id,
    transactionId: outgoing ? evt.unsigned?.transaction_id : undefined,
    chatID: room.id,
    accountID: room.account,
    senderID: evt.sender,
    senderName: room.members.get(evt.sender)?.fullName ?? evt.sender,
    isSender: outgoing,
    sortKey: String(evt.origin_server_ts),
    timestamp,
    text:
      media && name === c.body
        ? ""
        : escapeHtml(c.body ?? "").replaceAll("\n", "<br>"),
    isDeleted: Boolean(
      evt.unsigned?.redacted_because || removed.has(evt.event_id),
    ),
    seen,
    linkedMessageID: c["m.relates_to"]?.["m.in_reply_to"]?.event_id,
    editedTimestamp: edited
      ? new Date(edited.origin_server_ts).toISOString()
      : undefined,
    sendStatus: outgoing
      ? {
          status:
            status === "SUCCESS" ||
            (evt.sender !== self && status === undefined)
              ? "SUCCESS"
              : status === "FAIL_PERMANENT"
                ? "FAIL_PERMANENT"
                : status === "FAIL_RETRIABLE"
                  ? "FAIL_RETRIABLE"
                  : "PENDING",
          timestamp,
        }
      : undefined,
    attachments: media
      ? [
          {
            id: c.url,
            fileName: name,
            mimeType: c.info?.mimetype,
            type:
              c.msgtype === "m.image"
                ? "img"
                : c.msgtype === "m.video"
                  ? "video"
                  : c.msgtype === "m.audio"
                    ? "audio"
                    : "unknown",
          },
        ]
      : [],
    reactions: relations
      .filter((e) => e.type === "m.reaction" && !removed.has(e.event_id))
      .map((e) => ({
        id: e.event_id,
        participantID: e.sender,
        reactionKey: e.content["m.relates_to"]?.key ?? "",
      })),
  };
}
export function capabilities(raw: Record<string, unknown>): ChatCapabilities {
  const keys = {
    read_receipts: "readReceipts",
    edit_max_age: "editMaxAge",
    delete_max_age: "deleteMaxAge",
    edit_max_count: "editMaxCount",
    allowed_reactions: "allowedReactions",
    max_text_length: "maxTextLength",
    reply: "reply",
    edit: "edit",
    delete: "delete",
    reaction: "reaction",
    formatting: "formatting",
  };
  return Object.fromEntries(
    Object.entries(keys)
      .filter(([k]) => raw[k] !== undefined)
      .map(([k, v]) => [v, raw[k]]),
  );
}
