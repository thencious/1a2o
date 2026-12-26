import { expect, it, vi } from "vitest";
import {
  conditionRows,
  conditionGroup,
  finishConditions,
  type ConditionRow,
} from "./condition-rows";
import { matchesEvent, workflowSchema, type Workflow } from "./workspace";
import { visibleGroups, storeGroups } from "./mail-triggers";
import { triggerSummary } from "./rule-editor";
import { sentMailSince } from "./mail-event";
import { canObserve } from "./event-queue";
import { planEvents } from "./events";
import { previewRules } from "./preview";
import { timerPair } from "./timers";

vi.mock("server-only", () => ({}));

const received: ConditionRow = {
  trigger: "mail.received",
  comparison: { field: "title", operator: "contains", value: "quote" },
};
const labeled: ConditionRow = {
  trigger: "mail.received",
  comparison: { field: "labels", operator: "equals", value: "To Reply" },
};
const fromAlex: ConditionRow = {
  trigger: "mail.received",
  comparison: { field: "sender", operator: "equals", value: "Alex" },
};
const sample = {
  id: "m",
  messageId: "m",
  mailboxId: "work",
  title: "Quote",
  sender: "Alex",
  text: "",
  direction: "Incoming",
  labels: ["To Reply", "Project"],
  time: 500,
};
function ruleFor(
  rows: ConditionRow[],
  scoped = true,
  more: ConditionRow[][] = [],
) {
  const stored = storeGroups(
    [rows, ...more].map((row) => conditionGroup(row)),
    scoped ? "work" : undefined,
  );
  return workflowSchema.parse(
    finishConditions({
      ...stored,
      id: "test",
      name: "Quotes",
      enabled: true,
      actions: [{ kind: "tasks.create" as const, title: "Review" }],
    }),
  );
}
const config = (rule: Workflow) => ({
  enabled: true,
  rules: [rule],
  revision: "v1",
  since: { [rule.id]: 1 },
});

it("combines subject, label and sender in any order on the same email", async () => {
  for (const scoped of [true, false])
    for (const order of [
      [received, labeled, fromAlex],
      [labeled, fromAlex, received],
      [fromAlex, received, labeled],
    ]) {
      const rule = ruleFor(order, scoped);
      const rows = conditionRows(visibleGroups(rule)[0]);
      expect(rows.map((r) => r.comparison)).toEqual(
        order.map((r) => r.comparison),
      );
      const book = config(rule);
      expect(sentMailSince(book, "me@example.com", "work")).toBeUndefined();
      expect(
        canObserve(book, { trigger: rule.trigger, item: sample }, 500),
      ).toEqual([rule]);
      expect(
        canObserve(
          book,
          { trigger: rule.trigger, item: { ...sample, labels: undefined } },
          500,
        ),
      ).toEqual([]);
      for (const direction of ["Incoming", "Outgoing"])
        for (const mailboxId of ["work", "home"])
          for (const title of ["Quote", "Unrelated"])
            for (const sender of ["Alex", "Sam"])
              for (const labels of [
                ["FYI", "To Reply"],
                ["Marketing"],
                [],
                undefined,
              ]) {
                const item = {
                  ...sample,
                  direction,
                  mailboxId,
                  title,
                  sender,
                  labels,
                };
                const expected =
                  direction === "Incoming" &&
                  (!scoped || mailboxId === "work") &&
                  title === "Quote" &&
                  sender === "Alex" &&
                  !!labels?.includes("To Reply");
                const event = scoped
                  ? "mail.inbox"
                  : direction === "Incoming"
                    ? "mail.received"
                    : "mail.sent";
                expect(matchesEvent(rule, event, item)).toBe(expected);
                expect(
                  matchesEvent(
                    rule,
                    scoped ? "mail.received" : "mail.inbox",
                    item,
                  ),
                ).toBe(false);
              }
      expect(
        (await previewRules("u", book, rule.trigger, sample, true)).ruleIds,
      ).toEqual([rule.id]);
      expect(
        await planEvents(
          "u",
          book,
          [
            { trigger: "mail.received", item: sample },
            { trigger: "mail.inbox", item: sample },
          ],
          500,
          true,
        ),
      ).toHaveLength(1);
    }
});

it("negates only the label comparison in its own OR group", async () => {
  const rule = ruleFor(
    [received, fromAlex, { ...labeled, join: "andNot" }],
    true,
    [
      [
        {
          trigger: "mail.sent",
          comparison: { field: "text", operator: "starts", value: "Memo" },
        },
      ],
    ],
  );
  const summary = triggerSummary(rule);
  expect(summary).toContain("Alex");
  expect(summary).toContain("To Reply");
  for (const sender of ["Alex", "Sam", undefined])
    for (const labels of [["To Reply"], ["FYI"], [], undefined]) {
      const item = { ...sample, sender, labels };
      const expected =
        sender === "Alex" && !!labels && !labels.includes("To Reply");
      expect(matchesEvent(rule, "mail.inbox", item)).toBe(expected);
      expect(
        (await previewRules("u", config(rule), "mail.inbox", item, true))
          .ruleIds,
      ).toEqual(expected ? [rule.id] : []);
    }
  expect(
    matchesEvent(rule, "mail.inbox", {
      ...sample,
      direction: "Outgoing",
      text: "Memo to self",
    }),
  ).toBe(true);
  expect(
    matchesEvent(rule, "mail.inbox", {
      ...sample,
      direction: "Outgoing",
      text: "Other",
    }),
  ).toBe(false);
  expect(
    matchesEvent(rule, "mail.inbox", {
      ...sample,
      labels: [],
      mailboxId: "home",
    }),
  ).toBe(false);
});

it("excludes matching subjects without polling sent mail for a label", () => {
  const rule = ruleFor([labeled, fromAlex, { ...received, join: "andNot" }]);
  for (const id of ["work", "home"])
    expect(sentMailSince(config(rule), "a@example.org", id)).toBeUndefined();
  expect(matchesEvent(rule, "mail.inbox", sample)).toBe(false);
  expect(matchesEvent(rule, "mail.inbox", { ...sample, title: "Other" })).toBe(
    true,
  );
  expect(
    matchesEvent(rule, "mail.inbox", {
      ...sample,
      direction: "Outgoing",
      title: "Other",
    }),
  ).toBe(false);
  expect(
    matchesEvent(rule, "mail.inbox", {
      ...sample,
      title: "Other",
      sender: "Sam",
    }),
  ).toBe(false);
});

it("round trips independent label comparisons in OR groups and keeps them on a timer setter", () => {
  const rule = ruleFor(
    [
      labeled,
      fromAlex,
      {
        trigger: "mail.received",
        comparison: { field: "text", operator: "excludes", value: "demo" },
      },
    ],
    true,
    [
      [
        {
          trigger: "mail.received",
          comparison: {
            field: "labels",
            operator: "equals",
            value: "Actioned",
          },
        },
        {
          trigger: "mail.received",
          comparison: { field: "title", operator: "starts", value: "Done" },
        },
      ],
    ],
  );
  const reopened = visibleGroups(rule).map(conditionRows);
  expect(reopened.map((g) => g[0].comparison?.value)).toEqual([
    "To Reply",
    "Actioned",
  ]);
  const saved = ruleFor(reopened[0], true, reopened.slice(1));
  expect(saved).toEqual(rule);
  expect(matchesEvent(saved, "mail.inbox", sample)).toBe(true);
  expect(matchesEvent(saved, "mail.inbox", { ...sample, text: "demo" })).toBe(
    false,
  );
  expect(
    matchesEvent(saved, "mail.inbox", {
      ...sample,
      title: "Done",
      labels: ["Actioned"],
    }),
  ).toBe(true);
  const [setter, listener] = timerPair(saved, { anchor: "now", offset: 30 });
  expect(workflowSchema.parse(setter)).toEqual(setter);
  expect(workflowSchema.parse(listener)).toEqual(listener);
  expect(matchesEvent(setter, "mail.inbox", sample)).toBe(true);
  for (const alt of [
    { sender: "Sam" },
    { mailboxId: "home" },
    { labels: [] },
  ]) {
    expect(matchesEvent(setter, "mail.inbox", { ...sample, ...alt })).toBe(
      false,
    );
  }
  expect(
    matchesEvent(listener, "mail.timer", {
      ...sample,
      timerId: setter.actions[0].timer?.id,
    }),
  ).toBe(true);
  expect(
    matchesEvent(listener, "mail.timer", { ...sample, timerId: "another" }),
  ).toBe(false);
});

it("leaves optional fields bare while preserving a required direction and explicit exclusions", () => {
  const blank = { field: "any", operator: "contains", value: "" } as const;
  const base = ruleFor([{ trigger: "mail.received", comparison: blank }]);
  expect(base.filters).toEqual([
    { field: "direction", operator: "equals", value: "Incoming" },
  ]);
  const filtered = ruleFor([
    labeled,
    { trigger: "mail.received", comparison: blank },
  ]);
  expect(filtered.filters).toEqual([...base.filters, labeled.comparison]);
  expect(
    matchesEvent(filtered, "mail.inbox", { ...sample, sender: "Sam" }),
  ).toBe(true);
  expect(
    ruleFor(
      [
        { trigger: "notes.created" },
        { trigger: "notes.created", comparison: blank },
      ],
      false,
    ).filters,
  ).toEqual([]);
  expect(() =>
    ruleFor(
      [{ trigger: "notes.created", join: "andNot", comparison: blank }],
      false,
    ),
  ).toThrow();
});
