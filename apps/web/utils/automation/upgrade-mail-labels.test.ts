import { expect, it, vi } from "vitest";
import { upgradeMailLabels } from "./upgrade-mail-labels";
import { matchesEvent, workflowSchema, type Workflow } from "./workspace";
import { visibleGroups } from "./mail-triggers";

vi.mock("server-only", () => ({}));
const previous = {
  id: "rule",
  name: "Reply rule",
  trigger: "mail.status",
  filters: [],
  actions: [{ kind: "mail.star" }],
  enabled: true,
};
const convert = (patch: Record<string, unknown> = {}) => {
  const original = { ...previous, ...patch } as unknown as Workflow;
  const migrated = workflowSchema.parse(
    upgradeMailLabels(original, [original]),
  );
  expect(upgradeMailLabels(migrated, [migrated])).toBe(migrated);
  return migrated;
};
const item = {
  id: "one",
  title: "Design",
  text: "Quote",
  sender: "Morgan",
  mailboxId: "a",
  labels: ["To Reply"],
};
const field = {
  field: "conversationStatus",
  operator: "equals",
  value: "To Reply",
};
it("limits a legacy bare assessment to mail with a reply label in either direction", () => {
  for (const mailboxId of [undefined, "a"]) {
    const rule = convert({ mailboxId });
    for (const trigger of ["mail.received", "mail.sent"] as const) {
      const direction = trigger === "mail.received" ? "Incoming" : "Outgoing";
      for (const labels of [
        ["To Reply"],
        ["FYI", "Other"],
        ["Awaiting Reply"],
        ["Actioned"],
        ["Marketing"],
        [],
        undefined,
      ]) {
        const match = matchesEvent(rule, mailboxId ? "mail.inbox" : trigger, {
          ...item,
          labels,
          direction,
        });
        expect(match).toBe(!!labels?.length && labels[0] !== "Marketing");
      }
    }
  }
});
it("preserves AND NOT of a compound condition and an independent OR group", () => {
  const rule = convert({
    filters: [
      {
        ...field,
        join: "andNot",
        where: { field: "sender", operator: "equals", value: "Morgan" },
      },
      { field: "direction", operator: "equals", value: "Incoming" },
    ],
    orTriggers: [
      {
        trigger: "mail.sent",
        filters: [{ field: "title", operator: "contains", value: "Design" }],
      },
    ],
  });
  expect(matchesEvent(rule, "mail.received", item)).toBe(false);
  expect(matchesEvent(rule, "mail.received", { ...item, sender: "Sam" })).toBe(
    true,
  );
  expect(
    matchesEvent(rule, "mail.received", { ...item, labels: ["FYI"] }),
  ).toBe(true);
  expect(
    matchesEvent(rule, "mail.received", { ...item, labels: ["Marketing"] }),
  ).toBe(false);
  expect(matchesEvent(rule, "mail.sent", { ...item, labels: [] })).toBe(true);
  expect(matchesEvent(rule, "mail.sent", { ...item, title: "Other" })).toBe(
    false,
  );
});
it("keeps direction-specific exclusions inside the correct alternative", () => {
  const rule = convert({
    filters: [
      field,
      {
        field: "direction",
        operator: "equals",
        value: "Incoming",
        join: "andNot",
        where: { field: "title", operator: "contains", value: "Design" },
      },
    ],
  });
  expect(matchesEvent(rule, "mail.received", item)).toBe(false);
  expect(matchesEvent(rule, "mail.received", { ...item, title: "Other" })).toBe(
    true,
  );
  expect(matchesEvent(rule, "mail.sent", item)).toBe(true);
  expect(visibleGroups(rule)).toHaveLength(2);
});
it("retains impossible comparisons in a disabled rule without broadening delivery", () => {
  const rule = convert({ filters: [field, { ...field, value: "FYI" }] });
  expect(rule.enabled).toBe(false);
  expect(rule.filters.map((f) => f.value)).toEqual(["To Reply", "FYI"]);
  expect(
    matchesEvent(rule, "mail.received", {
      ...item,
      labels: ["To Reply", "FYI"],
    }),
  ).toBe(false);
});
it("doesn't duplicate a broader existing group or revive a timer listener as a mail event", () => {
  const broad = convert({
    orTriggers: [{ trigger: "mail.received", filters: [] }],
  });
  expect(
    visibleGroups(broad).filter((g) => g.trigger === "mail.received"),
  ).toEqual([{ trigger: "mail.received", filters: [] }]);
  const timer = convert({
    trigger: "mail.timer",
    timerId: "follow",
    filters: [field],
  });
  expect(
    matchesEvent(timer, "mail.timer", { ...item, timerId: "follow" }),
  ).toBe(true);
  expect(
    matchesEvent(timer, "mail.timer", {
      ...item,
      timerId: "follow",
      labels: ["Marketing"],
    }),
  ).toBe(false);
  expect(matchesEvent(timer, "mail.received", item)).toBe(false);
});
it("removes only the obsolete action metadata when the same action is used from another tab", () => {
  const rule = convert({
    trigger: "notes.created",
    actions: [
      {
        kind: "mail.label",
        target: "one",
        messageId: "{messageId}",
        label: "To Reply",
        threadStatus: "TO_REPLY",
      },
    ],
  });
  expect(rule.actions).toEqual([
    {
      kind: "mail.label",
      target: "one",
      messageId: "{messageId}",
      label: "To Reply",
    },
  ]);
});
