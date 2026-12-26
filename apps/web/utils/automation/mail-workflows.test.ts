import { scopeNotice } from "./prompt-scope";
import { describe, expect, it } from "vitest";
import { getAction, getRule } from "@/__tests__/helpers";
import type { RuleWithActions } from "@/utils/types";
import { SystemType } from "@/generated/prisma/enums";
import { defaultEditorRule, switchTrigger } from "./rule-editor";
import {
  matchesEvent,
  saveWorkflows,
  workflowSchema,
  type Workflow,
} from "./workspace";
import {
  importMailboxRules,
  mailboxCandidates,
  mailboxWorkflow,
  replaceMailboxRules,
  rulesInMailbox,
} from "./mail-workflows";
import {
  historyRules,
  selectHistoryLabels,
  historyDecisionCurrent,
} from "./mail-history";

const types = [
  SystemType.COLD_EMAIL,
  SystemType.NEWSLETTER,
  SystemType.MARKETING,
  SystemType.CALENDAR,
  SystemType.RECEIPT,
  SystemType.NOTIFICATION,
  SystemType.TO_REPLY,
  SystemType.AWAITING_REPLY,
  SystemType.FYI,
  SystemType.ACTIONED,
];
const records = (mailboxId: string) =>
  types
    .map(
      (type, index): RuleWithActions => ({
        ...getRule(
          `Condition ${type}`,
          [
            getAction({ label: type, labelId: `provider-${type}` }),
            ...(type === "TO_REPLY"
              ? [getAction({ type: "DRAFT_EMAIL" })]
              : []),
          ],
          type,
        ),
        systemType: type,
        id: `${mailboxId}_${type}`,
        emailAccountId: mailboxId,
        runOnThreads: index >= 6,
      }),
    )
    .reverse();
const addresses = ["a", "b", "c", "d", "e"];
const rows = addresses.flatMap(records);
const imported = importMailboxRules({ rules: [], since: {} }, rows)!;
const book = { ...imported, enabled: true, revision: "one" };
const inbox = rulesInMailbox(book.rules, "a");
const trigger = "mail.inbox" as const;
const item = {
  id: "msg",
  mailboxId: "a",
  text: "Text",
  title: "Title",
  thread: "New or continuing",
  direction: "Incoming",
  mailStage: "Live",
};

describe("mailbox rules in the shared rule book", () => {
  it("imports every ordinary label and draft exactly once, preserving priority, identity and scope", () => {
    expect(book.rules).toHaveLength(45);
    expect(importMailboxRules(book, rows)).toBeNull();
    expect(saveWorkflows.safeParse({ ...book, domain: "mail" }).success).toBe(
      true,
    );
    for (const account of addresses) {
      const rules = rulesInMailbox(book.rules, account);
      expect(rules.map((r) => r.name)).toEqual(types.slice(1));
      expect(rules.map((r) => r.id)).toEqual(
        types.slice(1).map((t) => `${account}_${t}`),
      );
      expect(
        rules.every(
          (r) =>
            r.trigger === trigger &&
            r.prompt?.startsWith("Condition ") &&
            r.promptSteps?.join() === "match",
        ),
      ).toBe(true);
      expect(
        rules.every((r) =>
          matchesEvent(r, trigger, { ...item, mailboxId: account }),
        ),
      ).toBe(true);
      expect(
        rules.some((r) =>
          matchesEvent(r, trigger, { ...item, mailboxId: "different" }),
        ),
      ).toBe(false);
      expect(rules[5].actions).toEqual([
        { kind: "mail.label", label: "TO_REPLY" },
        { kind: "mail.draftReply", threadDraft: true },
      ]);
      expect(rules.slice(0, 5).every((r) => r.matchPolicy === "all")).toBe(
        true,
      );
      expect(rules.slice(5).every((r) => r.matchPolicy === "first")).toBe(true);
      expect(
        rules.filter((r) => r.exclusiveGroup).map((r) => r.exclusiveGroup),
      ).toEqual(new Array(4).fill("Conversation status"));
    }
  });
  it("doesn't move a shared workflow before another mailbox when deleting the preceding row", () => {
    const other = rulesInMailbox(book.rules, "b")[0];
    const shared = switchTrigger(inbox[1], "mail.received");
    const before = [inbox[0], other, shared, inbox[2]];
    const edited = [shared, inbox[2]];
    expect(replaceMailboxRules(before, "a", edited)).toEqual([
      other,
      ...edited,
    ]);
  });
  it("never resurrects a deleted, retargeted, reordered or paused rule when the provider still has its ID", () => {
    const changed: Workflow[] = [
      { ...inbox[3], enabled: false },
      { ...inbox[0], prompt: "new condition" },
      ...inbox.slice(4),
    ];
    const rules = replaceMailboxRules(book.rules, "a", changed);
    expect(importMailboxRules({ ...book, rules }, rows)).toBeNull();
    expect(rulesInMailbox(rules, "a")).toEqual(changed);
    for (const other of addresses.slice(1))
      expect(rulesInMailbox(rules, other)).toEqual(
        rulesInMailbox(book.rules, other),
      );
    const retarget = switchTrigger(inbox[0], "mail.received");
    expect(retarget.mailboxId).toBeUndefined();
    expect(workflowSchema.safeParse(retarget).success).toBe(true);
    expect(
      mailboxCandidates({ ...book, rules: [retarget] }, "a", "Incoming"),
    ).toEqual([]);
    const fresh = defaultEditorRule("mail", "a");
    expect(fresh.trigger).toBe(trigger);
    expect(
      matchesEvent(fresh, trigger, { ...item, direction: "Outgoing" }),
    ).toBe(false);
  });
  it("honors editable direction and reply filters, including thread continuity", () => {
    expect(mailboxCandidates(book, "a", "Outgoing").map((r) => r.name)).toEqual(
      ["TO_REPLY", "AWAITING_REPLY", "ACTIONED"],
    );
    expect(
      mailboxCandidates(book, "a", "Incoming", "Historical").map((r) => r.name),
    ).toEqual([...types.slice(1, 7), "FYI"]);
    const reply = { ...item, thread: "Other reply" };
    expect(matchesEvent(inbox[0], trigger, reply)).toBe(false);
    expect(
      matchesEvent(inbox[0], trigger, {
        ...reply,
        continuingRules: [inbox[0].id],
      }),
    ).toBe(true);
    expect(matchesEvent({ ...inbox[0], filters: [] }, trigger, reply)).toBe(
      true,
    );
    expect(
      mailboxCandidates({ ...book, enabled: false }, "a", "Incoming"),
    ).toEqual([]);
    expect(
      mailboxCandidates(
        { ...book, rules: inbox.map((r) => ({ ...r, enabled: false })) },
        "a",
        "Incoming",
      ),
    ).toEqual([]);
  });
  it("uses ordinary actions for Gmail and Outlook onboarding choices", () => {
    const record = rows[5];
    for (const [type, kind] of [
      ["ARCHIVE", "mail.archive"],
      ["MARK_READ", "mail.read"],
      ["MOVE_FOLDER", "mail.move"],
      ["STAR", "mail.star"],
    ] as const) {
      const rule = mailboxWorkflow({
        ...record,
        actions: [getAction({ type, folderId: "folder" })],
      });
      expect(rule?.actions[0].kind).toEqual(kind);
    }
  });
  it("keeps cold mail separate and skips imports which would lose legacy conditions or attachments", () => {
    const record = rows[4];
    expect(
      mailboxWorkflow({ ...record, systemType: "COLD_EMAIL" }),
    ).toBeUndefined();
    expect(
      mailboxWorkflow({ ...record, from: "filter@example.org" }),
    ).toBeUndefined();
    expect(
      mailboxWorkflow({
        ...record,
        actions: [getAction({ label: "Label", delayInMinutes: 5 })],
      }),
    ).toBeUndefined();
    expect(mailboxWorkflow({ ...record, enabled: false })?.enabled).toBe(false);
  });
  it("preserves history labels across all five mailbox imports when selecting the displayed window explicitly", () => {
    const configured = {
      ...book,
      rules: book.rules.map((rule) => ({
        ...rule,
        scope: "thread" as const,
        historyLimit: 8,
      })),
    };
    for (const mailbox of addresses) {
      const original = historyRules(rows, mailbox, book);
      const explicit = historyRules(rows, mailbox, configured);
      const ids = (set: typeof original) =>
        set.ordered.filter((r) => r.workflow).map((r) => r.id);
      expect(ids(original).length).toBeGreaterThan(0);
      expect(ids(explicit)).toEqual(ids(original));
      const offers = new Set(ids(original));
      const selected = (set: typeof original) =>
        selectHistoryLabels(set.ordered, offers, {
          ...item,
          mailboxId: mailbox,
        }).map((r) => [r.id, r.actions]);
      expect(selected(explicit)).toEqual(selected(original));
    }
  });

  it("keeps live context out of the preview-only bulk pass without discarding ordinary labels", () => {
    const rules: Workflow[] = [
      { ...inbox[0], scope: "item" },
      { ...inbox[1], scope: "thread" },
      { ...inbox[2], scope: "thread", historyLimit: 2 },
      { ...inbox[3], scope: "tab", historyLimit: 4 },
      { ...inbox[4], context: ["notes"] },
    ];
    const { ordered } = historyRules(records("a"), "a", { ...book, rules });
    expect(ordered.flatMap((r) => (r.workflow ? [r.id] : []))).toEqual([
      inbox[0].id,
    ]);
    expect(rules.map((rule) => !!scopeNotice(rule))).toEqual([
      false,
      true,
      true,
      true,
      true,
    ]);
    expect(
      scopeNotice({ ...rules[2], actions: [{ kind: "mail.star" }] }),
    ).toBeUndefined();
  });

  it("projects the original action positions and dependency chain when labeling old mail", () => {
    const subject: Workflow = {
      ...inbox[0],
      prompt: "",
      matchPolicy: "all",
      exclusiveGroup: undefined,
      actions: [
        { kind: "mail.label", label: "High", exclusiveGroup: "Rank" },
        { kind: "mail.draftReply", threadDraft: true },
        {
          kind: "mail.label",
          label: "After draft",
          exclusiveGroup: "State",
          requirePrevious: true,
        },
        { kind: "mail.label", label: "Independent", exclusiveGroup: null },
      ],
    };
    const next: Workflow = {
      ...subject,
      id: "next",
      actions: [
        { kind: "mail.label", label: "Low", exclusiveGroup: "Rank" },
        {
          kind: "mail.label",
          label: "After low",
          exclusiveGroup: "State",
          requirePrevious: true,
        },
        { kind: "mail.label", label: "Open", exclusiveGroup: "Updated" },
      ],
    };
    const final: Workflow = {
      ...subject,
      id: "final",
      actions: [
        { kind: "mail.label", label: "Waiting", exclusiveGroup: "State" },
      ],
    };
    const { ordered } = historyRules([], "a", {
      ...book,
      rules: [subject, next, final],
    });
    const selected = selectHistoryLabels(ordered, new Set(), {
      ...item,
      mailStage: "Historical",
    });
    expect(selected.flatMap((r) => r.actions.map((a) => a.label))).toEqual([
      "High",
      "Independent",
      "Open",
      "Waiting",
    ]);
  });

  it("lets one exclusive All label replace every other candidate in a historical pass", () => {
    const labels = ["Weak", "Only", "Other"];
    const rules: Workflow[] = labels.map((label, index) => ({
      ...inbox[0],
      id: label,
      prompt: "",
      matchPolicy: "all",
      exclusiveGroup: undefined,
      actions: [
        {
          kind: "mail.label",
          label,
          exclusiveGroup: [null, "All", "Stage"][index],
        },
      ],
    }));
    const { ordered } = historyRules([], "a", { ...book, rules });
    const selected = selectHistoryLabels(ordered, new Set(), {
      ...item,
      mailStage: "Historical",
    });
    expect(selected.flatMap((r) => r.actions.map((a) => a.label))).toEqual([
      "Only",
    ]);
  });

  it("uses the edited prompt, order, exclusions and label, including on history retries", () => {
    const changes: Workflow[] = [
      inbox[7],
      inbox[5],
      {
        ...inbox[0],
        prompt: "Apply to workshops",
        actions: [{ kind: "mail.label", label: "Workshops" }],
      },
      { ...inbox[1], enabled: false },
    ];
    const edited = { ...book, rules: changes };
    const { ordered } = historyRules(records("a"), "a", edited);
    expect(ordered.map((r) => r.name)).toEqual([
      "COLD_EMAIL",
      "FYI",
      "TO_REPLY",
      "NEWSLETTER",
    ]);
    expect(ordered.at(-1)).toMatchObject({
      instructions: "Apply to workshops",
      actions: [{ label: "Workshops" }],
    });
    expect(ordered.at(-1)?.actions[0].labelId).toBeUndefined();
    const event = { ...item, mailStage: "Historical" };
    const selected = selectHistoryLabels(
      ordered,
      new Set(inbox.map((r) => r.id)),
      event,
    );
    expect(selected.map((r) => r.name)).toEqual(["FYI", "NEWSLETTER"]);
    expect(
      selectHistoryLabels(
        ordered,
        new Set(ordered.map((r) => r.id)),
        event,
      ).map((r) => r.name),
    ).toEqual(["COLD_EMAIL"]);
    const retry = {
      ruleId: "a_NEWSLETTER",
      actionItems: [{ label: "Workshops" }],
    };
    expect(historyDecisionCurrent(retry, ordered, edited)).toBe(true);
    expect(
      historyDecisionCurrent(
        { ...retry, matchMetadata: { activeSince: 42 } },
        ordered,
        edited,
      ),
    ).toBe(false);
    expect(
      historyDecisionCurrent(
        { ...retry, actionItems: [{ label: "NEWSLETTER" }] },
        ordered,
        edited,
      ),
    ).toBe(false);
    expect(
      historyDecisionCurrent(
        { ...retry, ruleId: "a_MARKETING" },
        ordered,
        edited,
      ),
    ).toBe(false);
  });
});
