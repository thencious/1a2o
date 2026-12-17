import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { assertBeeperOwner } from "@/utils/beeper/connection";
import { nativePreferences, provision } from "@/utils/native-messages/host";
import { syncRooms } from "@/utils/native-messages/sync";
import type { RoomPresence } from "@/utils/messages/presence";

export const GET = withAuth("messages/presence", async (request) => {
  assertBeeperOwner(request.auth.userId);
  const ids = [...new Set(request.nextUrl.searchParams.getAll("room"))];
  if (
    ids.length > 128 ||
    ids.some(
      (id) => id.length > 255 || !/^![^:\s]+:messaging\.localhost$/.test(id),
    )
  )
    return NextResponse.json(
      { error: "Invalid direct conversation list" },
      { status: 400 },
    );
  const prefs = await nativePreferences();
  const result: RoomPresence = {};
  if (
    prefs?.owner === request.auth.userId &&
    prefs.backend !== "desktop" &&
    ids.length
  ) {
    const rooms = await syncRooms();
    const accounts = new Map<string, { room: string; contact: string }[]>();
    for (const id of ids) {
      const r = rooms.get(id);
      if (
        !r ||
        r.type !== "single" ||
        !["whatsapp", "discord", "telegram", "slack"].includes(r.key)
      )
        continue;
      const peers = [...r.members.values()].filter(
        (p) => !p.isSelf && p.id.startsWith("@" + r.key + "_"),
      );
      const contact =
        r.key === "whatsapp"
          ? r.remoteId
          : peers.length === 1
            ? peers[0].id.slice(r.key.length + 2).split(":")[0]
            : undefined;
      if (!contact || !r.account.startsWith(r.key + "/") || r.account.length <= r.key.length + 1) continue;
      const batch = accounts.get(r.account) ?? [];
      batch.push({ room: id, contact });
      accounts.set(r.account, batch);
    }
    await Promise.all(
      Array.from(accounts, async ([account, batch]) => {
        const slash = account.indexOf("/");
        const values = await provision(
          account.slice(0, slash),
          "contact-presence",
          { ids: batch.map((entry) => entry.contact) },
          account.slice(slash + 1),
          2500,
        ).catch(() => null);
        for (const entry of batch) {
          const value = values?.[entry.contact];
          if (
            value === "online" ||
            value === "away" ||
            value === "busy" ||
            value === "offline"
          )
            result[entry.room] = value;
        }
      }),
    );
  }
  return NextResponse.json(result, {
    headers: { "Cache-Control": "private, no-store" },
  });
});
