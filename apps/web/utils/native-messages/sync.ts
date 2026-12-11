import "server-only";
import { matrixJSON, networks, provision } from "./host";
import {
  capabilities,
  chat,
  self,
  visible,
  type MatrixEvent,
  type Room,
} from "./events";
import { SafeError } from "@/utils/error";

type RoomSync = {
  state?: { events: MatrixEvent[] };
  timeline?: { events: MatrixEvent[] };
  unread_notifications?: { notification_count: number };
  ephemeral?: {
    events: {
      type: string;
      content: Record<string, { "m.read"?: Record<string, unknown> }>;
    }[];
  };
};
type Sync = {
  next_batch: string;
  rooms?: {
    join?: Record<string, RoomSync>;
    leave?: Record<string, unknown>;
    invite?: Record<string, { invite_state: { events: MatrixEvent[] } }>;
  };
  account_data?: {
    events: {
      type: string;
      content: {
        global?: {
          room?: { rule_id: string; enabled: boolean; actions: unknown[] }[];
        };
      };
    }[];
  };
};
const rooms = new Map<string, Room>();
const ownWhatsAppProfiles = new Map<
  string,
  { mxid?: string; retryAfter: number }
>();

async function identifyOwnProfiles() {
  const logins = new Set(
    [...rooms.values()]
      .filter((r) => r.key === "whatsapp")
      .map((r) => r.account.slice("whatsapp/".length)),
  );
  await Promise.all(
    [...logins].map(async (login) => {
      if (!/^\d{6,16}$/.test(login)) return;
      const previous = ownWhatsAppProfiles.get(login);
      if (previous && Date.now() < previous.retryAfter) return;
      try {
        const profile = await provision(
          "whatsapp",
          "resolve_identifier/%2B" + login,
          undefined,
          login,
          3000,
        );
        if (!/^@whatsapp_[^:]+:messaging\.localhost$/.test(profile.mxid))
          throw new Error();
        ownWhatsAppProfiles.set(login, {
          mxid: profile.mxid,
          retryAfter: Date.now() + 86400000,
        });
      } catch {
        ownWhatsAppProfiles.set(login, {
          mxid: previous?.mxid,
          retryAfter: Date.now() + 60000,
        });
      }
    }),
  );
  for (const r of rooms.values()) {
    if (r.key !== "whatsapp") continue;
    const own = ownWhatsAppProfiles.get(
      r.account.slice("whatsapp/".length),
    )?.mxid;
    const member = own && r.members.get(own);
    if (member) member.isSelf = true;
  }
}
let since = "";
let lastSync = 0;
let pending: Promise<void> | undefined;

export async function syncRooms(force = false) {
  if (force || Date.now() - lastSync > 2000) {
    pending ??= sync().finally(() => {
      pending = undefined;
    });
    await pending;
  }
  return rooms;
}
async function sync() {
  const index = await networks();
  const filter = JSON.stringify({ room: { timeline: { limit: 30 } } });
  const response: Sync = await matrixJSON(
    "/sync?" +
      new URLSearchParams({
        filter,
        timeout: "0",
        ...(since ? { since } : {}),
      }),
  );
  const bots = new Map(
    Object.entries(index)
      .filter(([, n]) => n.port)
      .map(([k, n]) => [
        "@" + k + "bot:messaging.localhost",
        { key: k, name: n.name },
      ]),
  );
  for (const [id, r] of Object.entries(response.rooms?.invite ?? {})) {
    const invite = r.invite_state.events.find(
      (e) => e.type === "m.room.member" && e.state_key === self,
    );
    if (invite && bots.has(invite.sender))
      await matrixJSON(
        "/rooms/" + encodeURIComponent(id) + "/join",
        "POST",
        {},
      );
  }
  for (const [id, update] of Object.entries(response.rooms?.join ?? {})) {
    const events = [
      ...(update.state?.events ?? []),
      ...(update.timeline?.events ?? []),
    ];
    let room = rooms.get(id);
    const meta = events.find(
      (e) =>
        (e.type === "m.bridge" || e.type === "uk.half-shot.bridge") &&
        e.content.bridgebot &&
        bots.has(e.content.bridgebot) &&
        e.sender === e.content.bridgebot,
    );
    if (meta) {
      const net = bots.get(meta.content.bridgebot!)!;
      const kind =
        meta.content["com.beeper.room_type.v2"] ??
        meta.content["com.beeper.room_type"];
      if (net.key === "discord" && kind !== "dm" && kind !== "group_dm") {
        rooms.delete(id);
        continue;
      }
      room ??= {
        id,
        key: net.key,
        account: "",
        title: "",
        network: net.name,
        type: "group",
        members: new Map(),
        recent: new Map(),
        receipts: new Map(),
        caps: {},
        unread: 0,
        muted: false,
      };
      room.account =
        net.key + "/" + (meta.content.channel?.["fi.mau.receiver"] ?? "");
      room.remoteId = meta.content.channel?.id;
      room.type = kind === "dm" ? "single" : "group";
      room.title = meta.content.channel?.displayname || room.title;
      rooms.set(id, room);
    }
    if (!room) continue;
    for (const e of events) {
      if (e.type === "m.room.member" && e.state_key && !bots.has(e.state_key)) {
        if (e.content.membership === "join")
          room.members.set(e.state_key, {
            id: e.state_key,
            fullName: e.content.displayname,
            isSelf: e.state_key === self,
          });
        else room.members.delete(e.state_key);
      } else if (e.type === "m.room.name" && e.content.name)
        room.title = e.content.name;
      else if (
        e.type === "com.beeper.room_features" &&
        bots.get(e.sender)?.key === room.key
      )
        room.caps = capabilities(e.content as Record<string, unknown>);
      if (e.state_key === undefined && e.event_id) {
        room.recent.set(e.event_id, e);
        if (
          visible(e) &&
          (!room.latest || e.origin_server_ts >= room.latest.origin_server_ts)
        )
          room.latest = e;
      }
    }
    while (room.recent.size > 500)
      room.recent.delete(room.recent.keys().next().value!);
    if (update.unread_notifications)
      room.unread = update.unread_notifications.notification_count ?? 0;
    for (const event of update.ephemeral?.events ?? [])
      if (event.type === "m.receipt")
        for (const [eventId, content] of Object.entries(event.content))
          for (const person of Object.keys(content["m.read"] ?? {}))
            room.receipts.set(person, eventId);
  }
  for (const ruleEvent of response.account_data?.events ?? [])
    if (ruleEvent.type === "m.push_rules") {
      const muted = new Set(
        ruleEvent.content.global?.room
          ?.filter((r) => r.enabled && r.actions.includes("dont_notify"))
          .map((r) => r.rule_id),
      );
      for (const room of rooms.values()) room.muted = muted.has(room.id);
    }
  for (const id of Object.keys(response.rooms?.leave ?? {})) rooms.delete(id);
  await identifyOwnProfiles();
  since = response.next_batch;
  lastSync = Date.now();
}
export async function localRoom(id: string) {
  const room = (await syncRooms()).get(id);
  if (!room)
    throw new SafeError(
      "This conversation belongs to another connection or is no longer available.",
    );
  return room;
}
export async function chatPage(cursor?: string, limit = 200) {
  const sorted = [...(await syncRooms()).values()].sort(
    (a, b) =>
      (b.latest?.origin_server_ts ?? 0) - (a.latest?.origin_server_ts ?? 0) ||
      a.id.localeCompare(b.id),
  );
  const start = cursor ? sorted.findIndex((r) => r.id === cursor) + 1 : 0;
  if (cursor && !start)
    throw new SafeError("The conversation list changed. Refresh Messages.");
  const rows = sorted.slice(start, start + limit);
  return {
    items: rows.map(chat),
    hasMore: start + rows.length < sorted.length,
    oldestCursor: rows.at(-1)?.id ?? null,
  };
}
