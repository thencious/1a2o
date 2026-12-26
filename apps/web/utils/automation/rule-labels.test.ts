import { timerPair } from "./timers";
import { describe, expect, it } from "vitest";
import {
  composeLabels,
  selectRuleActions,
  withLabelChoices,
  conflictingLabelGroup,
  labelGroups,
  peersForLabel,
  ruleGroupProblem,
} from "./rule-labels";
import { workflowSchema, type RuleAction, type Workflow } from "./workspace";

const rule = (
  label: string,
  exclusiveGroup?: string | null,
  mailboxId = "one",
): Workflow => ({
  id: label,
  name: label,
  enabled: true,
  trigger: "mail.inbox",
  mailboxId,
  filters: [],
  exclusiveGroup,
  actions: [{ kind: "mail.label", label }],
});

describe("grouped label changes", () => {
  const rules = [
    rule("Waiting", "Status"),
    rule("Answered", "status"),
    rule("Urgent", "Priority"),
    rule("Normal", "Priority"),
    rule("Bookkeeping"),
    rule("Travel", null),
    rule("Different inbox", "Status", "two"),
    {
      ...rule("Same name in another tab", "Status"),
      actions: [
        { kind: "messages.label" as const, label: "Text", target: "one" },
      ],
    },
  ];
  it("selects only peers for the same destination, normalizing group and label spelling", () => {
    const groups = labelGroups(rules, "mail", "one");
    expect(peersForLabel(groups, "  WAITING ")).toEqual(["Answered"]);
    expect(peersForLabel(groups, "Travel")).toEqual([]);
    expect(peersForLabel(groups, "Normal")).toEqual(["Urgent"]);
    expect(peersForLabel(labelGroups(rules, "mail", "two"), "Waiting")).toEqual(
      [],
    );
  });
  it("replaces a previous winner and preserves unrelated, independent and unrecognized labels", () => {
    const groups = labelGroups(rules, "mail", "one");
    const old = ["Waiting", "Urgent", "Bookkeeping", "External"];
    const next = composeLabels(groups, old, ["Answered", "Travel"]);
    expect(next).toEqual([
      "Answered",
      "Travel",
      "Urgent",
      "Bookkeeping",
      "External",
    ]);
    expect(composeLabels(groups, next, ["Answered", "Travel"])).toEqual(next);
    expect(
      composeLabels(groups, next, ["Normal", "Waiting", "Answered"]),
    ).toEqual(["Normal", "Waiting", "Travel", "Bookkeeping", "External"]);
    expect(composeLabels(groups, old, [])).toEqual(old);
  });
  it("rejects ambiguous membership only where destinations overlap", () => {
    const broad = { ...rule("Low", "Status"), mailboxId: undefined };
    const targeted = rule("Low", "Priority", "two");
    const optOut = {
      ...broad,
      exclusiveGroup: undefined,
      actions: [
        { kind: "mail.label" as const, label: "Low", exclusiveGroup: null },
      ],
    };
    expect(conflictingLabelGroup([optOut, targeted])).toContain("Low");
    expect(conflictingLabelGroup([targeted, optOut])).toContain("Low");
    expect(
      conflictingLabelGroup([targeted, { ...optOut, mailboxId: "one" }]),
    ).toBeUndefined();
    expect(conflictingLabelGroup([broad, targeted])).toContain("Low");
    expect(conflictingLabelGroup([targeted, broad])).toContain("Low");
    expect(
      conflictingLabelGroup([targeted, rule("Low", "Status", "one")]),
    ).toBeUndefined();
    expect(
      conflictingLabelGroup([targeted, rule("low", "priority", "two")]),
    ).toBeUndefined();
  });
  it("uses the receiving app and target even for actions initiated elsewhere", () => {
    const target = (label: string, target: string): Workflow => ({
      ...rule(label, "Mood"),
      trigger: "notes.created",
      mailboxId: undefined,
      actions: [{ kind: "messages.label", label, target }],
    });
    const plans = [
      target("Happy", "chat"),
      target("Sad", "chat"),
      target("Somewhere else", "else"),
    ];
    expect(
      peersForLabel(labelGroups(plans, "messages", "chat"), "Happy"),
    ).toEqual(["Sad"]);
    expect(
      peersForLabel(labelGroups(plans, "messages", "else"), "Happy"),
    ).toEqual([]);
  });
  it("accepts manual and trigger-only groups, denies blank groups and contradictory actions", () => {
    const normal = rule("Urgent", "  Support     Priority  ");
    expect(workflowSchema.parse(normal).exclusiveGroup).toBe(
      "Support Priority",
    );
    expect(
      workflowSchema.safeParse({ ...normal, exclusiveGroup: "   " }).success,
    ).toBe(false);
    const manual = {
      ...normal,
      trigger: "messages.command",
      command: "/high",
      mailboxId: undefined,
      actions: [{ kind: "messages.label", label: "Urgent" }],
    };
    expect(workflowSchema.safeParse(manual).success).toBe(true);
    const both: RuleAction[] = [
      ...normal.actions,
      { kind: "mail.label", label: "Normal" },
    ];
    expect(ruleGroupProblem({ ...normal, actions: both })).toBeTruthy();
    expect(workflowSchema.safeParse({ ...normal, actions: both }).success).toBe(
      false,
    );
    expect(
      workflowSchema.safeParse({
        ...normal,
        exclusiveGroup: null,
        actions: both,
      }).success,
    ).toBe(true);
  });
  it("carries old dependencies into the same action plan as explicitly linked steps", () => {
    const earlier = rule("First", "State");
    const legacy = {
      ...rule("Second", "State"),
      actions: [
        ...rule("Second").actions,
        { kind: "mail.draftReply" as const, threadDraft: true },
      ],
    };
    const modern = withLabelChoices(legacy);
    expect(modern.actions[1].requirePrevious).toBe(true);
    expect(modern.actions[0].exclusiveGroup).toBe("State");
    const unlinked = {
      ...modern,
      actions: [
        modern.actions[0],
        { ...modern.actions[1], requirePrevious: undefined },
      ],
    };
    for (const row of [legacy, modern, unlinked]) {
      const current = selectRuleActions([earlier, row], () => true, {
        mailboxId: "one",
        messageId: "mail",
      });
      expect([...(current.chosen.get(row.id) ?? [])]).toEqual(
        row === unlinked ? [1] : [],
      );
      const next = selectRuleActions([row, earlier], () => true, {
        mailboxId: "one",
        messageId: "mail",
      });
      expect([...next.chosen.get(row.id)!]).toEqual([0, 1]);
    }
  });

  it.each([
    true,
    undefined,
  ])("keeps independent actions independent when an unrelated label is added (first match %s)", (first) => {
    const independent = (id: string): Workflow => ({
      ...rule(id),
      matchPolicy: "first",
      actions: [{ kind: "notes.create", title: id, text: "{text}" }],
    });
    const one = independent("one");
    const two = independent("two");
    for (const actions of [
      two.actions,
      [
        ...two.actions,
        { kind: "mail.label" as const, label: "Extra", exclusiveGroup: null },
      ],
    ]) {
      const { chosen, pending } = selectRuleActions(
        [one, { ...two, actions }],
        (r) => (r === one ? first : true),
        { mailboxId: "one" },
      );
      expect(chosen.get("two")).toEqual(new Set(actions.keys()));
      expect(chosen.has("one")).toBe(!!first);
      expect(pending).toEqual(first ? [] : [one]);
    }
  });

  it("makes groups local to label actions in a mixed workflow", () => {
    const draft = {
      ...rule("Awaiting"),
      actions: [
        { kind: "mail.label", label: "Awaiting", exclusiveGroup: "Status" },
        {
          kind: "mail.label",
          label: "Rush",
          exclusiveGroup: "  Delivery   speed ",
        },
        { kind: "mail.label", label: "Travel", exclusiveGroup: null },
        { kind: "notes.create", title: "{title}", text: "{text}" },
      ],
    };
    const stored = workflowSchema.parse(draft);
    const index = labelGroups(
      [...rules, stored, rule("Later", "delivery speed")],
      "mail",
      "one",
    );
    expect(peersForLabel(index, "Awaiting")).toEqual(["Waiting", "Answered"]);
    expect(peersForLabel(index, "Rush")).toEqual(["Later"]);
    expect(peersForLabel(index, "Travel")).toEqual([]);
    expect(stored.actions[1].exclusiveGroup).toBe("Delivery speed");
    expect(
      workflowSchema.safeParse({
        ...draft,
        actions: [{ kind: "notes.create", exclusiveGroup: "Status" }],
      }).success,
    ).toBe(false);
    expect(
      workflowSchema.safeParse({
        ...draft,
        actions: [
          ...draft.actions,
          { kind: "mail.label", label: "Waiting", exclusiveGroup: "status" },
        ],
      }).success,
    ).toBe(false);
  });

  it("keeps a timer listener in the mailbox of its original trigger", () => {
    const [setter, listener] = timerPair(rule("Deferred", "Status"), {
      anchor: "now",
      offset: 5,
    });
    const rows = [
      setter,
      listener,
      rule("Open", "Status", "one"),
      rule("Reply", "Status", "two"),
    ];
    expect(peersForLabel(labelGroups(rows, "mail", "one"), "Open")).toEqual([
      "Deferred",
    ]);
    expect(peersForLabel(labelGroups(rows, "mail", "two"), "Reply")).toEqual(
      [],
    );
    expect(
      conflictingLabelGroup([...rows, rule("Deferred", "Priority", "two")]),
    ).toBeUndefined();
  });
});

describe("label groups across destinations", () => {
  const old = rule("Old", "Stage");
  const stage = rule("Offered", "Stage");
  const independent = rule("Weekend", null);
  const global = rule("Private", "All");
  const global2 = rule("Junk", "  aLL ");
  const other = rule("Unrelated", "Stage", "two");
  const book = [old, independent, stage, global, other, global2];
  const groups = labelGroups(book, "mail", "one");

  it("selects the first exclusive All label regardless of ordinary rule order and keeps eligible non-label steps", () => {
    const mixed = {
      ...withLabelChoices(stage),
      actions: [
        ...withLabelChoices(stage).actions,
        {
          kind: "general.show" as const,
          text: "Blocked",
          requirePrevious: true,
        },
        { kind: "general.show" as const, text: "Independent" },
      ],
    };
    for (const ordering of [
      [independent, mixed, global, other, global2],
      [global, other, mixed, independent, global2],
    ]) {
      const { chosen, pending } = selectRuleActions(ordering, () => true, {});
      expect(pending).toEqual([]);
      expect([...chosen.keys()].sort()).toEqual([
        "Offered",
        "Private",
        "Unrelated",
      ]);
      expect([...chosen.get("Offered")!]).toEqual([2]);
    }
    expect([
      ...selectRuleActions([global2, ...book], () => true, {}).chosen.keys(),
    ]).toEqual(["Junk", "Unrelated"]);
  });

  it("removes previous labels across groups, including unknown ones, and releases the old All winner on a newer match", () => {
    const incoming = ["Weekend", "Private", "Offered", "Junk"];
    const one = composeLabels(groups, ["Manual", "Old"], incoming);
    expect(one).toEqual(["Private"]);
    expect(composeLabels(groups, one, incoming)).toEqual(one);
    expect(composeLabels(groups, one, [])).toEqual(one);
    expect(composeLabels(groups, one, ["Offered", "Weekend"])).toEqual([
      "Offered",
      "Weekend",
    ]);
    expect(composeLabels(groups, ["Private"], ["Unlisted"])).toEqual([
      "Unlisted",
    ]);
  });

  it("preserves a newer manual assignment if a delayed All match finishes after it", () => {
    expect(composeLabels(groups, ["Manual"], ["Private"], ["Manual"])).toEqual([
      "Manual",
    ]);
    expect(
      composeLabels(groups, ["Private"], ["Weekend", "Offered"], ["Private"]),
    ).toEqual(["Private"]);
  });

  it("does not let a skipped step reserve All in another destination", () => {
    const later: Workflow = {
      ...withLabelChoices(stage),
      actions: [
        { kind: "mail.label", label: "Offered", exclusiveGroup: "Stage" },
        {
          kind: "messages.label",
          target: "chat",
          label: "Suppress",
          exclusiveGroup: "All",
          requirePrevious: true,
        },
      ],
    };
    const unrelated: Workflow = {
      ...rule("Working"),
      actions: [{ kind: "messages.label", target: "chat", label: "Working" }],
    };
    const both = selectRuleActions([unrelated, old, later], () => true, {});
    expect([...both.chosen.keys()]).toEqual(["Working", "Old"]);
    const only = selectRuleActions([unrelated, later], () => true, {});
    expect([...only.chosen.keys()]).toEqual(["Offered"]);
  });

  it("waits for an unresolved All candidate only on its own destination", () => {
    const { chosen, pending } = selectRuleActions(
      book,
      (r) => (r === global ? undefined : true),
      {},
    );
    expect([...chosen.keys()]).toEqual(["Unrelated"]);
    expect(pending).toContain(global);
    expect(pending).toContain(global2);
    const resolved = selectRuleActions(
      book,
      (r) => r !== global && r !== global2,
      {},
    );
    expect([...resolved.chosen.keys()]).toEqual([
      "Old",
      "Weekend",
      "Unrelated",
    ]);
  });

  it("allows several unchecked members until an exclusive label from their own group matches", () => {
    const members = ["Review", "Estimate"].map((label) =>
      workflowSchema.parse({
        ...rule(label),
        actions: [
          {
            kind: "mail.label",
            label,
            exclusiveGroup: null,
            labelGroup: " Stage ",
          },
        ],
      }),
    );
    expect(members[0].actions[0].labelGroup).toBe("Stage");
    const rows = [...members, independent, stage];
    const local = labelGroups(rows, "mail", "one");
    expect(composeLabels(local, ["Weekend"], ["Review", "Estimate"])).toEqual([
      "Review",
      "Estimate",
      "Weekend",
    ]);
    expect(
      composeLabels(local, ["Review", "Estimate", "Weekend"], ["Offered"]),
    ).toEqual(["Offered", "Weekend"]);
    expect(composeLabels(local, ["Offered", "Weekend"], ["Estimate"])).toEqual([
      "Estimate",
      "Weekend",
    ]);
    expect([...selectRuleActions(rows, () => true, {}).chosen.keys()]).toEqual([
      "Weekend",
      "Offered",
    ]);
    expect([
      ...selectRuleActions(rows, (r) => r !== stage, {}).chosen.keys(),
    ]).toEqual(["Review", "Estimate", "Weekend"]);
    expect(
      workflowSchema.safeParse({
        ...stage,
        actions: [{ kind: "notes.create", labelGroup: "Stage" }],
      }).success,
    ).toBe(false);
  });

  it("rejects a request for two labels alongside an exclusive All on the same item", () => {
    const mixed = {
      ...global,
      exclusiveGroup: undefined,
      actions: [
        { kind: "mail.label" as const, label: "Only", exclusiveGroup: "All" },
        ...independent.actions,
      ],
    };
    expect(workflowSchema.safeParse(mixed).success).toBe(false);
    expect(
      workflowSchema.safeParse({
        ...mixed,
        actions: [
          mixed.actions[0],
          { kind: "messages.label", target: "chat", label: "Any" },
        ],
      }).success,
    ).toBe(true);
  });
});
