import { describe, expect, it } from "vitest";
import { mixedChatPage, isDirectRoom } from "./mixed-inbox";
import type { Account } from "@beeper/desktop-api/resources/accounts/accounts";
import type { ChatListResponse } from "@beeper/desktop-api/resources/chats/chats";
import type { Room } from "@/utils/native-messages/events";

const accounts = [
  {
    accountID: "whatsapp/100",
    network: "WhatsApp",
    loginID: "100",
    bridge: { id: "whatsapp" },
    status: "connected",
  },
  ...["100", "101"].map((id) => ({
    accountID: "whatsapp." + id,
    network: "WhatsApp",
    loginID: id,
    bridge: { id: "whatsapp" },
  })),
] as Account[];
function room(id: string, time: number, remoteId = id + "@lid"): Room {
  return {
    id: "!" + id + ":messaging.localhost",
    remoteId,
    key: "whatsapp",
    account: "whatsapp/100",
    network: "WhatsApp",
    type: "single",
    title: "Same name",
    members: new Map(),
    recent: new Map(),
    receipts: new Map(),
    caps: {},
    muted: false,
    unread: 0,
    latest: {
      type: "m.room.message",
      origin_server_ts: time,
      event_id: "$e",
      sender: "@a:test",
      content: { body: "test" },
    },
  };
}
function previous(
  id: string,
  time: number,
  contact = id,
  login = "100",
): ChatListResponse {
  return {
    id,
    type: "single",
    accountID: "whatsapp." + login,
    title: "Same name",
    network: "WhatsApp",
    unreadCount: 0,
    lastActivity: new Date(time).toISOString(),
    participants: {
      items: [{ id: "@whatsapp_lid-" + contact + ":beeper.local" }],
      hasMore: false,
      total: 1,
    },
  };
}
describe("conversation migration", () => {
  it("prefers the direct DM only for the same login and recipient, retaining older and unrelated conversations in order across pages", async () => {
    const direct = [room("42", 90), room("43", 70), room("44", 20)];
    const desk = [
      previous("a", 95, "42"),
      previous("b", 80, "42", "101"),
      previous("c", 75),
      previous("d", 60),
      previous("e", 10),
    ];
    const page = (cursor?: string) =>
      mixedChatPage(
        cursor,
        2,
        async () => new Map(direct.map((r) => [r.id, r])),
        async (c) => {
          const start = Number(c ?? 0),
            end = start + 2;
          return {
            items: desk.slice(start, end),
            hasMore: end < desk.length,
            oldestCursor: String(end),
          };
        },
        accounts,
      );
    const ids: string[] = [];
    let next: string | undefined;
    for (let i = 0; i < 10; i++) {
      const p = await page(next);
      ids.push(...p.items.map((x) => x.id));
      if (!p.hasMore) break;
      next = p.oldestCursor!;
    }
    expect(ids).toEqual([
      direct[0].id,
      "b",
      "c",
      direct[1].id,
      "d",
      direct[2].id,
      "e",
    ]);
  });
  it("can read each connection when the other is unavailable", async () => {
    const direct = room("1", 10),
      legacy = previous("legacy", 9);
    const down = async () => {
      throw Error("offline");
    };
    expect(
      (
        await mixedChatPage(
          undefined,
          20,
          down,
          async () => ({ items: [legacy], hasMore: false, oldestCursor: null }),
          accounts,
        )
      ).items.map((c) => c.id),
    ).toEqual(["legacy"]);
    expect(
      (
        await mixedChatPage(
          undefined,
          20,
          async () => new Map([[direct.id, direct]]),
          down,
          accounts,
        )
      ).items.map((c) => c.id),
    ).toEqual([direct.id]);
    await expect(
      mixedChatPage(undefined, 20, down, down, accounts),
    ).rejects.toThrow("offline");
    expect(isDirectRoom(direct.id)).toBe(true);
    expect(isDirectRoom("!existing:beeper.local")).toBe(false);
  });
});
