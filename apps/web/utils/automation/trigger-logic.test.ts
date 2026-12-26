import { describe, expect, it, vi } from "vitest";
import { canObserve } from "./event-queue";
import { planEvents } from "./events";
import {
  keepFilters,
  triggerExpression,
  triggerGroups,
  triggersFor,
} from "./trigger-logic";
import { manualSteps } from "./manual";
import { sampleCases } from "./sample";
import { timerPair } from "./timers";
import { previewRules } from "./preview";
import { sentMailSince } from "./mail-event";
import { mailboxCandidates } from "./mail-workflows";
import { prepareRuleSave } from "./prompt-review";
import { triggerSummary, switchTrigger, newTriggerGroup } from "./rule-editor";
import {
  commandDefaults,
  matchesEvent,
  workflowSchema,
  type Workflow,
} from "./workspace";

vi.mock("server-only", () => ({}));

const now = 12_000;
const message = {
  id: "m",
  title: "Team",
  text: "Quote",
  sender: "Jo",
  network: "SMS",
  time: now,
};
const rule: Workflow = {
  id: "quotes",
  name: "Quotes",
  enabled: true,
  trigger: "messages.received",
  filters: [
    { field: "sender", operator: "equals", value: "Kim" },
    { field: "text", operator: "contains", value: "price" },
    { join: "or", field: "text", operator: "contains", value: "quote" },
    { join: "andNot", field: "network", operator: "equals", value: "WhatsApp" },
  ],
  actions: [{ kind: "messages.label", label: "Quotes" }],
};
const mail: Workflow = {
  ...rule,
  trigger: "mail.inbox",
  mailboxId: "work",
  filters: [
    { field: "direction", operator: "equals", value: "Incoming" },
    {
      join: "or",
      field: "thread",
      operator: "equals",
      value: "New or continuing",
    },
    {
      join: "andNot",
      field: "mailStage",
      operator: "equals",
      value: "Historical",
    },
  ],
  actions: [{ kind: "mail.label", label: "Quotes" }],
};

describe("trigger logic", () => {
  it("round trips alternatives with AND and AND NOT inside each alternative", () => {
    const saved = workflowSchema.parse(JSON.parse(JSON.stringify(rule)));
    const match = (patch: Partial<typeof message>) =>
      matchesEvent(saved, "messages.received", { ...message, ...patch });
    expect(match({})).toBe(true);
    expect(match({ network: "WhatsApp" })).toBe(false);
    expect(match({ text: "price" })).toBe(false);
    expect(match({ text: "PRICE", sender: "kim", network: "WhatsApp" })).toBe(
      true,
    );
    expect(match({ text: "other", sender: "Kim" })).toBe(false);
    expect(matchesEvent(saved, "messages.timer", message)).toBe(false);
    expect(
      matchesEvent({ ...saved, enabled: false }, saved.trigger, message),
    ).toBe(false);
  });
  it("does not turn missing metadata into a positive exclusion", () => {
    const excluded = workflowSchema.parse({
      ...rule,
      filters: [
        { join: "andNot", field: "sender", operator: "starts", value: "jo" },
      ],
    });
    expect(
      matchesEvent(excluded, rule.trigger, { ...message, sender: undefined }),
    ).toBe(false);
    expect(matchesEvent(excluded, rule.trigger, message)).toBe(false);
    expect(
      matchesEvent(excluded, rule.trigger, { ...message, sender: "Kim" }),
    ).toBe(true);
  });
  it("preserves event and mailbox boundaries, including at partial capture", () => {
    const saved = workflowSchema.parse(mail);
    const config = book(saved);
    expect(mailboxCandidates(config, "work", "Outgoing")).toEqual([saved]);
    expect(mailboxCandidates(config, "work", "Outgoing", "Historical")).toEqual(
      [],
    );
    expect(mailboxCandidates(config, "personal", "Incoming")).toEqual([]);
    expect(sentMailSince(config, "me@example.org", "work")).toEqual(10);
    const item = {
      ...message,
      direction: "Outgoing",
      mailStage: "Live",
      mailboxId: "work",
    };
    expect(
      canObserve(
        config,
        { trigger: saved.trigger, item, deferred: "thread" },
        now,
      ),
    ).toEqual([saved]);
    expect(matchesEvent(saved, saved.trigger, item)).toBe(false);
    expect(
      matchesEvent(saved, saved.trigger, { ...item, thread: "Other reply" }),
    ).toBe(false);
    expect(
      matchesEvent(saved, saved.trigger, {
        ...item,
        thread: "Other reply",
        continuingRules: [saved.id],
      }),
    ).toBe(true);
    expect(
      matchesEvent(saved, saved.trigger, {
        ...item,
        thread: "New or continuing",
        mailboxId: "personal",
      }),
    ).toBe(false);
    expect(triggerSummary(saved)).toContain(" OR ");
    expect(triggerSummary(saved)).toContain(" AND NOT ");
  });
  it("does not drop an alternative or invert it while a source is still loading", () => {
    const saved: Workflow = {
      ...mail,
      filters: [
        { field: "direction", operator: "equals", value: "Outgoing" },
        {
          join: "andNot",
          field: "thread",
          operator: "equals",
          value: "Other reply",
        },
      ],
    };
    const item = { ...message, direction: "Outgoing", mailboxId: "work" };
    expect(
      canObserve(
        book(saved),
        { trigger: saved.trigger, item, deferred: "thread" },
        now,
      ),
    ).toEqual([saved]);
    expect(
      canObserve(
        book(saved),
        {
          trigger: saved.trigger,
          item: { ...item, direction: "Incoming" },
          deferred: "thread",
        },
        now,
      ),
    ).toEqual([]);
    expect(matchesEvent(saved, saved.trigger, item)).toBe(false);
  });
  it("clears stale exclusivity when a condition is removed and runs literal filters without AI", async () => {
    const previous: Workflow = {
      ...rule,
      matchPolicy: "first",
      prompt: "Find quotes",
      promptSteps: ["match"],
    };
    const first = workflowSchema.parse(
      prepareRuleSave({ ...previous, prompt: "  " }, previous),
    );
    expect(first.promptReview).toBeUndefined();
    expect(first.promptSteps).toBeUndefined();
    expect(first.matchPolicy).not.toBe("first");
    const config = book(
      first,
      { ...first, id: "next", filters: [] },
      {
        ...first,
        id: "excluded",
        filters: [{ field: "sender", operator: "equals", value: "Other" }],
      },
    );
    const events = [
      {
        trigger: rule.trigger,
        item: { ...message, sender: "Kim", text: "price quote" },
      },
    ];
    const actions = await planEvents("test", config, events, now, true);
    expect(actions.map((a) => a.ruleId)).toEqual([first.id, "next"]);
    expect(actions[0].prepare).toBeUndefined();
    expect(
      (
        await planEvents(
          "test",
          config,
          [{ trigger: rule.trigger, item: { ...message, text: "Other" } }],
          now,
          true,
        )
      ).map((a) => a.ruleId),
    ).toEqual(["next"]);
  });
  it("clears obsolete generation settings when the prompt is removed", () => {
    const previous: Workflow = {
      ...rule,
      format: "contacts",
      prompt: "Find contacts",
      promptSteps: ["write"],
    };
    const plain = workflowSchema.parse(
      prepareRuleSave({ ...previous, prompt: "" }, previous),
    );
    expect(plain.format).toBeUndefined();
    expect(plain.actions).toEqual(rule.actions);
  });
  it("keeps required structured actions usable when no shared prompt was supplied", () => {
    for (const initial of commandDefaults.slice(0, 2)) {
      const saved = workflowSchema.parse(
        prepareRuleSave({ ...initial, prompt: "" }, initial),
      );
      expect(saved.prompt?.trim() || "").toBe("");
      expect(saved.actions[0].transform?.format).toBe(initial.format);
      expect(saved.actions[0].transform?.historyLimit).toBe(
        initial.historyLimit,
      );
    }
  });
});

function book(...rules: Workflow[]) {
  return {
    rules,
    revision: "1",
    enabled: true,
    since: Object.fromEntries(rules.map((r) => [r.id, 10])),
  };
}

describe("alternative events and activation", () => {
  const notes: Workflow = {
    ...rule,
    trigger: "notes.created",
    orTriggers: ["notes.changed"],
    filters: [
      { field: "title", operator: "equals", value: "Team" },
      { join: "andNot", field: "text", operator: "contains", value: "private" },
    ],
    actions: [{ kind: "tasks.create", title: "{title}", text: "{text}" }],
  };
  it("observes, previews and plans both sources with the same exclusions", async () => {
    const config = book(workflowSchema.parse(notes));
    for (const trigger of ["notes.created", "notes.changed"] as const) {
      const observed = { trigger, item: message };
      expect(canObserve(config, observed, now).map((r) => r.id)).toEqual([
        notes.id,
      ]);
      const planned = await planEvents("test", config, [observed], now);
      expect(planned.map((a) => a.ruleId)).toEqual([notes.id]);
      expect(planned[0].prepare).toBeUndefined();
      const preview = await previewRules(
        "test",
        config,
        trigger,
        message,
        true,
      );
      expect(preview.previews).toMatchObject([
        { ruleId: notes.id, title: "Team", output: "Quote" },
      ]);
      const excluded = { ...message, text: "Private" };
      expect(canObserve(config, { trigger, item: excluded }, now)).toEqual([]);
      expect(
        (await previewRules("test", config, trigger, excluded, true)).previews,
      ).toEqual([]);
    }
    expect(
      canObserve(config, { trigger: "notes.checklist", item: message }, now),
    ).toEqual([]);
  });
  it("keeps policy ordering scoped to the actual event", async () => {
    const first: Workflow = {
      ...notes,
      id: "first",
      matchPolicy: "first",
      actions: [{ kind: "messages.label", label: "First", target: "chat" }],
    };
    const last: Workflow = {
      ...first,
      id: "last",
      actions: [{ kind: "messages.label", label: "Next", target: "chat" }],
      trigger: "notes.changed",
      orTriggers: undefined,
      filters: [],
    };
    const config = book(first, last, {
      ...last,
      id: "last-exclusive",
      actions: [{ kind: "messages.label", label: "Last", target: "chat" }],
      matchPolicy: "first",
    });
    const rows = await planEvents(
      "test",
      config,
      [
        { trigger: "notes.created", item: message },
        { trigger: "notes.changed", item: { ...message, id: "2" } },
        {
          trigger: "notes.changed",
          item: { ...message, id: "3", text: "private" },
        },
      ],
      now,
      true,
    );
    expect(rows.map((r) => [r.ruleId, r.item.id])).toEqual([
      ["first", "m"],
      ["first", "2"],
      ["last", "3"],
    ]);
  });
  it("keeps a filter group intact when the first term or an entire branch disappears", () => {
    const promoted = {
      ...rule,
      filters: keepFilters(rule.filters, (_, i) => i !== 2),
    };
    expect(
      matchesEvent(promoted, rule.trigger, { ...message, text: "other" }),
    ).toBe(true);
    expect(
      matchesEvent(promoted, rule.trigger, {
        ...message,
        sender: "Kim",
        text: "price",
        network: "WhatsApp",
      }),
    ).toBe(true);
    expect(
      matchesEvent(promoted, rule.trigger, {
        ...message,
        text: "other",
        network: "WhatsApp",
      }),
    ).toBe(false);
    const single = workflowSchema.parse({
      ...promoted,
      filters: keepFilters(promoted.filters, (_, i) => i === 2),
    });
    expect(matchesEvent(single, rule.trigger, message)).toBe(true);
    expect(
      matchesEvent(single, rule.trigger, { ...message, network: "WhatsApp" }),
    ).toBe(false);
  });
  it("validates scope, availability of common fields and task recursion on every event", () => {
    for (const alternative of [
      "notes.created",
      "tasks.created",
      "notes.command",
      "notes.hotkey",
      "notes.timer",
    ]) {
      expect(
        workflowSchema.safeParse({ ...notes, orTriggers: [alternative] })
          .success,
      ).toBe(false);
    }
    expect(
      workflowSchema.safeParse({ ...mail, orTriggers: ["mail.received"] })
        .success,
    ).toBe(false);
    expect(
      workflowSchema.safeParse({
        ...mail,
        trigger: "mail.status",
        orTriggers: ["mail.received"],
        mailboxId: undefined,
        filters: [mail.filters[0]],
      }).success,
    ).toBe(false);
    expect(
      workflowSchema.safeParse({
        ...notes,
        trigger: "tasks.created",
        orTriggers: ["tasks.analysis"],
        actions: [
          {
            kind: "tasks.analyze",
            transform: { format: "task", prompt: "Estimate" },
          },
        ],
      }).success,
    ).toBe(false);
  });
  it("uses the event set on the timer producer, never on its listener", () => {
    const [setter, listener] = timerPair(notes, { anchor: "now", offset: 20 });
    expect(workflowSchema.parse(setter).orTriggers).toEqual(["notes.changed"]);
    expect(workflowSchema.parse(listener).orTriggers).toBeUndefined();
    expect(matchesEvent(listener, "notes.changed", message)).toBe(false);
    expect(
      matchesEvent(listener, "notes.timer", {
        ...message,
        timerId: "unrelated",
      }),
    ).toBe(false);
    expect(
      matchesEvent(listener, "notes.timer", {
        ...message,
        timerId: listener.timerId,
      }),
    ).toBe(true);
  });
  it("applies the same filters to typed input and shortcuts before any action", () => {
    for (const trigger of ["notes.command", "notes.hotkey"] as const) {
      const typed = trigger === "notes.command";
      const manual = workflowSchema.parse({
        ...switchTrigger(notes, trigger),
        command: typed ? "/save" : "Ctrl+Alt+S",
      });
      expect(manual.orTriggers).toBeUndefined();
      for (const text of ["quote", "private"]) {
        const [sample] = sampleCases(
          trigger,
          {
            ...message,
            text: typed ? `/save ${text}` : "Ctrl+Alt+S",
            sourceText: text,
          },
          [manual],
        );
        expect(sample.binding).toBe(manual);
        expect(manualSteps(manual, sample.item).length).toBe(
          text === "quote" ? 1 : 0,
        );
      }
    }
  });
  it("does not wake a paused sync trigger or pause an active alternative", () => {
    const dual: Workflow = {
      ...rule,
      trigger: "calendars.created",
      filters: [],
      actions: [{ kind: "calendars.label", label: "Work" }],
      orTriggers: ["calendars.synced"],
    };
    const config = { ...book(dual), syncPaused: true };
    expect(
      canObserve(config, { trigger: "calendars.synced", item: message }, now),
    ).toEqual([]);
    expect(
      canObserve(config, { trigger: "calendars.created", item: message }, now),
    ).toEqual([dual]);
    expect(
      canObserve(
        { ...book(rule), syncPaused: true },
        { trigger: "messages.received", item: message },
        now,
      ),
    ).toEqual([]);
  });
});

it("carries the mail direction visibly into an alternative without broadening the rule to sent items", () => {
  const first = {
    trigger: mail.trigger,
    filters: [
      { field: "direction", operator: "equals", value: "Incoming" },
      { field: "title", operator: "contains", value: "ticket" },
    ] satisfies Workflow["filters"],
  };
  const next = newTriggerGroup(first);
  next.filters.push({ field: "any", operator: "contains", value: "quote" });
  const saved = workflowSchema.parse({
    ...mail,
    ...triggerExpression([first, next]),
  });
  expect(triggerSummary(saved).match(/New email/g)).toHaveLength(2);
  expect(
    matchesEvent(saved, "mail.inbox", {
      ...message,
      mailboxId: "work",
      direction: "Incoming",
    }),
  ).toBe(true);
  expect(
    matchesEvent(saved, "mail.inbox", {
      ...message,
      mailboxId: "work",
      direction: "Outgoing",
    }),
  ).toBe(false);
});

describe("one event per OR group", () => {
  const invoice = {
    field: "text",
    operator: "contains",
    value: "invoice",
  } as const;
  const receipt = { ...invoice, value: "receipt" };
  const privateNote = { ...invoice, join: "andNot", value: "private" } as const;
  const example: Workflow = {
    ...rule,
    trigger: "notes.created",
    filters: [invoice, privateNote],
    orTriggers: [
      { trigger: "notes.changed", filters: [receipt] },
      {
        trigger: "notes.created",
        filters: [{ ...invoice, field: "title", value: "Finance" }],
      },
    ],
    actions: [{ kind: "tasks.create", title: "{title}", text: "{text}" }],
  };

  it("keeps each event and its own conditions together through capture, preview, planning and a save", async () => {
    const saved = workflowSchema.parse(
      JSON.parse(JSON.stringify(prepareRuleSave(example))),
    );
    const config = book(saved);
    expect(triggersFor(saved)).toEqual(["notes.created", "notes.changed"]);
    const scenarios = [
      ["notes.created", "Team", "invoice", true],
      ["notes.created", "Team", "private invoice", false],
      ["notes.created", "Team", "receipt", false],
      ["notes.changed", "Team", "receipt", true],
      ["notes.changed", "Team", "invoice", false],
      ["notes.changed", "Finance", "invoice", false],
      ["notes.created", "Finance", "invoice", true],
      ["notes.created", "Finance", "other", true],
    ] as const;
    for (const [trigger, title, text, expected] of scenarios) {
      const item = { ...message, title, text };
      const count = expected ? 1 : 0;
      expect(canObserve(config, { trigger, item }, now)).toHaveLength(count);
      expect(
        (await previewRules("test", config, trigger, item, true)).previews,
      ).toHaveLength(count);
      expect(
        await planEvents("test", config, [{ trigger, item }], now),
      ).toHaveLength(count);
    }
    const summary = triggerSummary(saved);
    expect(summary.indexOf("invoice")).toBeLessThan(
      summary.indexOf("Note edited"),
    );
    expect(summary.indexOf("Note edited")).toBeLessThan(
      summary.indexOf("receipt"),
    );
    expect(summary.match(/New note/g)).toHaveLength(2);
  });

  it("expands saved shared ORs without changing the result or coupling edits", () => {
    const previous: Workflow = {
      ...rule,
      trigger: "contacts.created",
      orTriggers: ["contacts.changed"],
      actions: [{ kind: "notes.create" }],
    };
    const groups = triggerGroups(previous);
    expect(groups).toHaveLength(4);
    expect(groups.map((g) => g.filters.map((f) => f.join ?? "and"))).toEqual([
      ["and", "and"],
      ["and", "andNot"],
      ["and", "and"],
      ["and", "andNot"],
    ]);
    const copy = workflowSchema.parse({
      ...previous,
      ...triggerExpression(groups),
    });
    for (const source of triggersFor(previous))
      for (const text of ["quote", "price", "other"])
        for (const sender of ["Kim", "Jo"])
          for (const network of ["WhatsApp", "SMS"]) {
            const event = { ...message, text, sender, network };
            expect(matchesEvent(copy, source, event)).toBe(
              matchesEvent(previous, source, event),
            );
          }
    const edited = workflowSchema.parse({
      ...previous,
      ...triggerExpression(groups.slice(1)),
    });
    const kim = { ...message, sender: "Kim", text: "price" };
    expect(matchesEvent(edited, "contacts.created", kim)).toBe(false);
    expect(matchesEvent(edited, "contacts.changed", kim)).toBe(true);
    expect(matchesEvent(edited, "contacts.created", message)).toBe(true);
    expect(triggerGroups(previous)).toHaveLength(4);
  });

  it("uses each branch’s own labels for mail checks and sent folder polling", () => {
    const dual = workflowSchema.parse({
      ...rule,
      trigger: "mail.received",
      filters: [invoice],
      orTriggers: [
        {
          trigger: "mail.sent",
          filters: [{ field: "labels", operator: "equals", value: "To Reply" }],
        },
      ],
      actions: [{ kind: "mail.star" }],
    });
    const config = book(dual);
    expect(sentMailSince(config, "work@example.org", "work")).toBe(
      config.since[dual.id],
    );
    const item = { ...message, direction: "Outgoing" };
    expect(
      canObserve(config, { trigger: "mail.sent", item }, now),
    ).toHaveLength(0);
    const labeled = { ...item, labels: ["To Reply"] };
    expect(
      canObserve(config, { trigger: "mail.sent", item: labeled }, now),
    ).toHaveLength(1);
    expect(matchesEvent(dual, "mail.sent", { ...item, text: "invoice" })).toBe(
      false,
    );
    expect(matchesEvent(dual, "mail.sent", labeled)).toBe(true);
    expect(matchesEvent(dual, "mail.received", labeled)).toBe(false);
    expect(
      matchesEvent(dual, "mail.received", { ...item, text: "invoice" }),
    ).toBe(true);
    expect(
      workflowSchema.safeParse({
        ...dual,
        orTriggers: [
          {
            trigger: "mail.received",
            filters: [
              { field: "direction", operator: "equals", value: "Outgoing" },
            ],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("keeps the shared command and mailbox restriction when grouping same-event filters", () => {
    const typed = workflowSchema.parse({
      ...example,
      trigger: "notes.command",
      command: "/file",
      orTriggers: [{ trigger: "notes.command", filters: [receipt] }],
    });
    expect(manualSteps(typed, { ...message, text: "receipt" })).toHaveLength(1);
    expect(manualSteps(typed, { ...message, text: "memo" })).toHaveLength(0);
    const first = {
      trigger: mail.trigger,
      filters: [mail.filters[0], invoice],
    };
    const next = newTriggerGroup(first);
    expect(next.filters).toEqual([mail.filters[0]]);
    const saved = workflowSchema.parse({
      ...mail,
      ...triggerExpression([
        first,
        { ...next, filters: [...next.filters, receipt] },
      ]),
    });
    for (const text of ["receipt", "invoice"]) {
      const item = {
        ...message,
        text,
        mailboxId: "work",
        direction: "Incoming",
      };
      expect(matchesEvent(saved, mail.trigger, item)).toBe(true);
      expect(
        matchesEvent(saved, mail.trigger, { ...item, direction: "Outgoing" }),
      ).toBe(false);
      expect(
        matchesEvent(saved, mail.trigger, { ...item, mailboxId: "other" }),
      ).toBe(false);
    }
  });

  it("rejects scope changes, a bare event bypassing a narrower group, and duplicate task analysis", () => {
    for (const trigger of [
      "mail.status",
      "notes.timer",
      "notes.command",
      "notes.hotkey",
      "notes.created",
    ])
      expect(
        workflowSchema.safeParse({
          ...example,
          orTriggers: [{ trigger, filters: [] }],
        }).success,
      ).toBe(false);
    expect(
      workflowSchema.safeParse({
        ...example,
        orTriggers: [{ trigger: "notes.changed", filters: [] }],
      }).success,
    ).toBe(true);
    expect(
      workflowSchema.safeParse({
        ...example,
        trigger: "tasks.created",
        orTriggers: [{ trigger: "tasks.analysis", filters: [receipt] }],
        actions: [
          {
            kind: "tasks.analyze",
            transform: { format: "task", prompt: "Estimate" },
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("only arms a timer for a matching source and keeps the listener scoped to the timer", () => {
    const [producer, listener] = timerPair(example, {
      anchor: "now",
      offset: 3,
    });
    workflowSchema.parse(producer);
    workflowSchema.parse(listener);
    const item = { ...message, text: "receipt" };
    expect(matchesEvent(producer, "notes.created", item)).toBe(false);
    expect(matchesEvent(producer, "notes.changed", item)).toBe(true);
    expect(matchesEvent(listener, "notes.changed", item)).toBe(false);
    expect(
      matchesEvent(listener, "notes.timer", {
        ...item,
        timerId: listener.timerId,
      }),
    ).toBe(true);
  });
});

it("keeps past-deadline choices local to each event, even after promoting another group", () => {
  const past = { ...message, start: new Date(now - 1000).toISOString() };
  const group = {
    trigger: "tasks.scheduled",
    filters: [{ field: "title", operator: "equals", value: "Team" }],
  } as const;
  const task = workflowSchema.parse({
    ...rule,
    ...group,
    actions: [{ kind: "notes.create", title: "Due" }],
    orTriggers: [
      {
        ...group,
        includePast: true,
        filters: [{ field: "title", operator: "equals", value: "Archive" }],
      },
    ],
  });
  expect(matchesEvent(task, "tasks.scheduled", past, now)).toBe(false);
  expect(
    matchesEvent(task, "tasks.scheduled", { ...past, title: "Archive" }, now),
  ).toBe(true);
  expect(
    matchesEvent(
      task,
      "tasks.scheduled",
      { ...past, start: new Date(now + 1).toISOString() },
      now,
    ),
  ).toBe(true);
  const anyFuture = workflowSchema.parse({ ...task, filters: [] });
  expect(matchesEvent(anyFuture, "tasks.scheduled", past, now)).toBe(false);
  expect(
    matchesEvent(
      anyFuture,
      "tasks.scheduled",
      { ...past, title: "Archive" },
      now,
    ),
  ).toBe(true);
  expect(
    matchesEvent(
      anyFuture,
      "tasks.scheduled",
      { ...past, title: "Other", start: new Date(now + 1).toISOString() },
      now,
    ),
  ).toBe(true);
  const promoted = workflowSchema.parse({
    ...task,
    ...triggerExpression(triggerGroups(task).slice(1)),
  });
  expect(
    matchesEvent(
      promoted,
      "tasks.scheduled",
      { ...past, title: "Archive" },
      now,
    ),
  ).toBe(true);
  const older = workflowSchema.parse({
    ...task,
    trigger: "tasks.created",
    orTriggers: ["tasks.scheduled"],
    includePast: true,
  });
  const normalized = workflowSchema.parse({
    ...older,
    ...triggerExpression(triggerGroups(older)),
  });
  expect(matchesEvent(normalized, "tasks.scheduled", past, now)).toBe(true);
  expect(normalized.includePast).toBeUndefined();
});

it("checks same-event alternatives when the timer fires and keeps scoped mailbox filters on its producer", () => {
  const original = workflowSchema.parse({
    ...rule,
    trigger: "notes.created",
    filters: [rule.filters[1]],
    orTriggers: [
      {
        trigger: "notes.created",
        filters: [{ field: "text", operator: "contains", value: "quote" }],
      },
    ],
    actions: [{ kind: "notes.create", title: "Draft" }],
  });
  const [setup, fire] = timerPair(original, { anchor: "now", offset: 5 });
  expect(triggersFor(workflowSchema.parse(setup))).toEqual(["notes.created"]);
  const listener = workflowSchema.parse(fire);
  for (const text of ["price", "quote", "other"]) {
    expect(
      matchesEvent(listener, "notes.timer", {
        ...message,
        text,
        timerId: listener.timerId,
      }),
    ).toBe(text !== "other");
  }
  const [capture, send] = timerPair(mail, { anchor: "now", offset: 3 });
  expect(workflowSchema.parse(capture).mailboxId).toBe(mail.mailboxId);
  expect(workflowSchema.parse(send).mailboxId).toBeUndefined();
  expect(
    matchesEvent(capture, "mail.inbox", {
      ...message,
      mailboxId: "another",
      direction: "Incoming",
    }),
  ).toBe(false);
});
