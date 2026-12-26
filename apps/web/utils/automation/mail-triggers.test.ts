import { describe, it, expect, vi } from "vitest";
import { mailObservations, sentMailSince } from "./mail-event";
import { getMockMessage } from "@/__tests__/helpers";
import { canObserve } from "./event-queue";
import { planEvents } from "./events";
import { workflowSchema, matchesEvent, type Workflow } from "./workspace";
import {
  triggerSummary,
  defaultEditorRule,
  chooseTrigger,
} from "./rule-editor";
import { visibleGroups, storeGroups, sampleMailEvent } from "./mail-triggers";
import { previewRules } from "./preview";
import { mailboxCandidates } from "./mail-workflows";
import { sampleIndex } from "./library/catalog";
import { mail } from "./library/mail";
vi.mock("server-only", () => ({}));

const item = {
  id: "sample",
  title: "Planning",
  text: "Proposal",
  direction: "Incoming",
  mailboxId: "alpha",
  mailStage: "Live",
  time: 500,
};
const received: Workflow = {
  ...defaultEditorRule("mail", "alpha"),
  name: "Review",
  id: "mail1",
  actions: [{ kind: "tasks.create", title: "Review" }],
};
const sent: Workflow = {
  ...received,
  filters: [{ field: "direction", operator: "equals", value: "Outgoing" }],
};
const allSent: Workflow = {
  ...sent,
  trigger: "mail.sent",
  mailboxId: undefined,
  filters: [],
};
const config = (...rules: Workflow[]) => ({
  enabled: true,
  revision: "1",
  rules,
  since: Object.fromEntries(rules.map((r) => [r.id, 1])),
});
describe("Mail rule events", () => {
  it("keeps a mailbox and its thread conditions when selecting sent instead of new", () => {
    const initial: Workflow = {
      ...received,
      filters: [
        ...received.filters,
        { field: "thread", operator: "equals", value: "New or continuing" },
      ],
    };
    const [group] = visibleGroups(initial);
    expect(group.trigger).toBe("mail.received");
    expect(group.filters.map((f) => f.field)).toEqual(["thread"]);
    const next = workflowSchema.parse({
      ...initial,
      ...storeGroups([{ ...group, trigger: "mail.sent" }], "alpha"),
    });
    const event = {
      ...item,
      direction: "Outgoing",
      thread: "New or continuing",
    };
    expect(matchesEvent(next, "mail.inbox", event)).toBe(true);
    expect(
      matchesEvent(next, "mail.inbox", { ...event, thread: "Other reply" }),
    ).toBe(false);
    expect(
      matchesEvent(next, "mail.inbox", { ...event, mailboxId: "beta" }),
    ).toBe(false);
    expect(
      matchesEvent(next, "mail.inbox", { ...event, direction: "Incoming" }),
    ).toBe(false);
    expect(triggerSummary(next)).toContain("Sent email");
    expect(triggerSummary(next)).toContain("New or continuing");
    expect(triggerSummary(next)).not.toMatch(
      /Outgoing|Direction|Mailbox activity/,
    );
  });
  it("represents both directions as independent OR groups, including legacy predicates and exclusions", () => {
    const rules: Workflow[] = [
      { ...received, filters: [] },
      sent,
      received,
      {
        ...sent,
        filters: [
          {
            field: "direction",
            operator: "equals",
            join: "andNot",
            value: "Incoming",
          },
        ],
      },
      {
        ...sent,
        filters: [
          { field: "direction", operator: "starts", value: "Out" },
          { field: "title", operator: "equals", value: "Planning" },
          { field: "text", operator: "equals", join: "or", value: "Proposal" },
        ],
      },
    ];
    expect(visibleGroups(rules[0]).map((g) => g.trigger)).toEqual([
      "mail.received",
      "mail.sent",
    ]);
    for (const r of rules) {
      const next = workflowSchema.parse({
        ...r,
        ...storeGroups(visibleGroups(r), r.mailboxId),
      });
      for (const direction of ["Incoming", "Outgoing"])
        for (const mailboxId of ["alpha", "beta"])
          for (const title of ["Planning", "Other"])
            for (const text of ["Proposal", "Other"]) {
              const e = { ...item, title, direction, mailboxId, text };
              expect(matchesEvent(next, "mail.inbox", e)).toBe(
                matchesEvent(r, "mail.inbox", e),
              );
            }
    }
  });
  it("only delivers an all-inboxes sent rule for messages actually sent and keeps the capture mailbox", async () => {
    const rule = workflowSchema.parse({
      ...sent,
      ...storeGroups(visibleGroups(sent), undefined),
    });
    expect(rule.trigger).toBe("mail.sent");
    expect(rule.mailboxId).toBeUndefined();
    expect(sentMailSince(config(rule), "a@example.com", "alpha")).toBe(1);
    expect(
      sentMailSince(config(received), "a@example.com", "alpha"),
    ).toBeUndefined();
    expect(
      sentMailSince(config(sent), "b@example.com", "beta"),
    ).toBeUndefined();
    for (const id of ["alpha", "beta"]) {
      const email = getMockMessage();
      const account = { id, email: `${id}@example.com` };
      const incoming = mailObservations(email, account, "Incoming", 500);
      const outgoing = mailObservations(email, account, "Outgoing", 500);
      const book = config(rule);
      const steps = await planEvents(
        "sample",
        book,
        [...incoming, ...outgoing],
        500,
        true,
      );
      expect(steps).toHaveLength(1);
      expect(steps[0].item).toMatchObject({
        mailboxId: id,
        direction: "Outgoing",
        messageId: email.id,
      });
      expect(
        incoming.flatMap((event) => canObserve(book, event, 500)),
      ).toHaveLength(0);
      expect(
        outgoing.flatMap((event) => canObserve(book, event, 500)),
      ).toHaveLength(1);
      expect(mailboxCandidates(book, id, "Outgoing")).toEqual([]);
    }
  });
  it("preserves event-specific filters in an OR rule and tests the same events", async () => {
    const groups = visibleGroups({ ...received, filters: [] });
    groups[0].filters = [
      { field: "text", operator: "equals", value: "Proposal" },
    ];
    groups[1].filters = [{ field: "text", operator: "equals", value: "Offer" }];
    for (const id of ["alpha", undefined]) {
      const rule = workflowSchema.parse({
        ...received,
        ...storeGroups(groups, id),
      });
      for (const group of groups) {
        const preview = sampleMailEvent(group.trigger, id);
        for (const text of ["Proposal", "Offer"]) {
          const result = await previewRules(
            "u",
            config(rule),
            preview.trigger,
            { ...item, ...preview.item, text },
            true,
          );
          expect(result.ruleIds).toEqual(
            (text === "Proposal") === (group.trigger === "mail.received")
              ? [rule.id]
              : [],
          );
        }
      }
    }
  });
  it("honors labels and mailbox scope when deciding to check the sent folder", () => {
    const rule = workflowSchema.parse({
      ...sent,
      ...storeGroups(
        [
          {
            trigger: "mail.sent",
            filters: [
              { field: "labels", operator: "equals", value: "To Reply" },
            ],
          },
        ],
        "alpha",
      ),
    });
    const msg = {
      ...item,
      direction: "Outgoing",
      labels: ["To Reply", "Sales"],
    };
    expect(matchesEvent(rule, "mail.inbox", msg)).toBe(true);
    expect(
      matchesEvent(rule, "mail.inbox", { ...msg, mailboxId: "beta" }),
    ).toBe(false);
    expect(
      matchesEvent(rule, "mail.inbox", { ...msg, direction: "Incoming" }),
    ).toBe(false);
    expect(
      sentMailSince(config(rule), "x@example.com", "beta"),
    ).toBeUndefined();
    expect(sentMailSince(config(rule), "x@example.com", "alpha")).toBe(1);
    expect(triggerSummary(rule)).toContain("Label");
    expect(triggerSummary(rule)).toContain("To Reply");
  });
  it("prepares only the selected sent source when the first OR group is a label on new email", async () => {
    const rule = workflowSchema.parse({
      ...sent,
      ...storeGroups(
        [
          {
            trigger: "mail.received",
            filters: [{ field: "labels", operator: "equals", value: "FYI" }],
          },
          {
            trigger: "mail.sent",
            filters: [
              { field: "title", operator: "equals", value: "Planning" },
            ],
          },
        ],
        "alpha",
      ),
    });
    const book = { ...config(rule), sentFrom: 42 };
    expect(sentMailSince(book, "a@example.com", "alpha")).toBe(42);
    expect(sentMailSince(book, "b@example.com", "beta")).toBeUndefined();
    expect(mailboxCandidates(book, "alpha", "Outgoing")).toEqual([rule]);
    expect(mailboxCandidates(book, "alpha", "Incoming")).toEqual([rule]);
    const msg = { ...item, direction: "Outgoing", messageId: "m123" };
    expect(matchesEvent(rule, "mail.inbox", msg)).toBe(true);
    expect(matchesEvent(rule, "mail.inbox", item)).toBe(false);
    expect(matchesEvent(rule, "mail.inbox", { ...item, labels: ["FYI"] })).toBe(
      true,
    );
    expect(
      matchesEvent(rule, "mail.inbox", {
        ...msg,
        title: "Other",
        labels: ["FYI"],
      }),
    ).toBe(false);
    const steps = await planEvents(
      "sample",
      book,
      [{ trigger: "mail.inbox", item: msg }],
      500,
      true,
    );
    expect(steps.map((s) => s.ruleId)).toEqual([rule.id]);
  });
  it("allows the same number of user conditions for both scopes", () => {
    const filters = Array.from({ length: 16 }, (_, i) => ({
      field: "title" as const,
      operator: "contains" as const,
      value: String(i),
    }));
    for (const mailboxId of ["alpha", undefined]) {
      const stored = storeGroups(
        [{ trigger: "mail.sent", filters }],
        mailboxId,
      );
      expect(
        visibleGroups(workflowSchema.parse({ ...sent, ...stored }))[0].filters,
      ).toEqual(filters);
      expect(
        workflowSchema.safeParse({
          ...sent,
          ...stored,
          filters: [...stored.filters, filters[0]],
        }).success,
      ).toBe(false);
    }
  });
  it("does not turn a previously selected email event into a hidden filter on a timer", () => {
    for (const original of [received, sent]) {
      const listener = workflowSchema.parse({
        ...chooseTrigger(original, "mail.timer", "alpha"),
        timerId: "follow-up",
      });
      expect(listener.filters).toEqual([]);
      for (const direction of ["Incoming", "Outgoing"]) {
        expect(
          matchesEvent(listener, "mail.timer", {
            ...item,
            timerId: "follow-up",
            direction,
          }),
        ).toBe(true);
      }
    }
    const explicit: Workflow = {
      ...allSent,
      filters: [{ field: "labels", operator: "equals", value: "FYI" }],
    };
    expect(chooseTrigger(explicit, "mail.timer", "alpha").filters).toEqual(
      explicit.filters,
    );
  });
  it("uses the public event name in the library and differentiates inbox scope", () => {
    expect(triggerSummary(allSent)).toContain("All inboxes");
    expect(triggerSummary(sent)).toContain("This inbox");
    const sample = sampleIndex(mail).find(
      (e) => e.sample.trigger === "mail.inbox",
    )!;
    expect(sample.trigger).toContain("Sent email");
    expect(sample.filters.join(" ")).not.toMatch(/Direction|Outgoing/);
  });
});
