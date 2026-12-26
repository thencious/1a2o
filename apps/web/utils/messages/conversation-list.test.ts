import { expect, it } from "vitest";
import type { Conversation } from "@/utils/beeper/types";
import {
  conversationCounts,
  conversationCategories,
  indexConversations,
} from "./conversation-list";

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
  const multi = indexConversations([
    { ...a, ruleLabels: ["Business", "Notification"] },
    d,
  ]);
  expect(
    Object.fromEntries(conversationCounts(multi, "X", "Notification")),
  ).toEqual({ all: 2, "tag:Business": 1, "tag:Notification": 1, "app:X": 1 });
  const entries = indexConversations([{ ...a, members: [a, b, c] }, d]);
  const counts = conversationCounts(entries, "WhatsApp", "Business");
  expect(Object.fromEntries(counts)).toEqual({
    all: 2,
    "tag:Business": 1,
    "app:X": 1,
    "app:WhatsApp": 1,
  });
});

it("uses the current category names in rule order and keeps labels still in use", () => {
  const rules = [
    { enabled: true, label: "Triage", action: "label" },
    { enabled: false, label: "Archived", action: "label" },
    { enabled: true, label: "School", action: "label" },
    { enabled: true, label: "Not a label", action: "actions" },
  ];
  expect(conversationCategories([], rules)).toEqual(["Triage", "School"]);
  expect(
    conversationCategories([{ labels: ["School", "Other"] }], rules),
  ).toEqual(["Triage", "School", "Other"]);
  expect(conversationCategories([{ labels: ["Older label"] }])).toEqual([
    "Older label",
  ]);
  expect(conversationCategories([], [])).toEqual([]);
});
