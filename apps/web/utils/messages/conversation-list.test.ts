import { expect, it } from "vitest";
import type { Conversation } from "@/utils/beeper/types";
import { conversationCounts, indexConversations } from "./conversation-list";

it("counts a combined chat once per network and respects the other active filter", () => {
  const chat = (
    id: string,
    network: string,
    ruleLabel: string,
  ): Conversation => ({
    id,
    network,
    ruleLabel,
    title: id,
    preview: "",
    account: "",
    accountId: id,
    time: "",
    group: false,
    unread: 0,
    readOnly: false,
  });
  const a = chat("a", "Twitter", "Business");
  const b = chat("b", "X", "Business");
  const c = chat("c", "WhatsApp", "Business");
  const d = chat("d", "SMS", "Casual");
  const entries = indexConversations([{ ...a, members: [a, b, c] }, d]);
  const counts = conversationCounts(entries, "WhatsApp", "Business");
  expect(Object.fromEntries(counts)).toEqual({
    all: 2,
    "tag:Business": 1,
    "app:X": 1,
    "app:WhatsApp": 1,
  });
});
