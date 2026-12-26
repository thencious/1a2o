import { describe, it, expect, vi } from "vitest";
import { getAction, getRule } from "@/__tests__/helpers";
import { getRuleConfig } from "@/utils/rule/consts";
import { SYSTEM_RULE_ORDER } from "@/utils/rule/sort";
import { importMailboxRules } from "@/utils/automation/mail-workflows";
import { planEvents } from "@/utils/automation/events";
import { draftWorkspaceRule } from "@/utils/automation/draft-rule";

vi.mock("server-only", () => ({}));
vi.mock("@/utils/ai-routing/text-route", () => ({
  textActionRoute: async () => ({ provider: "free" }),
}));

// Synthetic messages, offline rule definitions, preview only. No provider
// credentials, personal mailbox data, saved changes or executable deliveries.
const enabled =
  process.env.RUN_AI_TESTS === "true" &&
  !!process.env.OPENROUTER_API_KEY &&
  process.env.OPENROUTER_BASE_URL === "http://127.0.0.1:3010/api/v1";

describe.runIf(enabled)("Shared mailbox prompts", () => {
  it("allows overlapping labels and one exclusive reply label alongside a draft", async () => {
    const rows = SYSTEM_RULE_ORDER.filter(
      (type) => type !== "COLD_EMAIL" && type !== "OTP",
    ).map((type) => {
      const r = getRuleConfig(type);
      return {
        ...getRule(
          r.instructions,
          [
            getAction({ label: r.label }),
            ...(type === "TO_REPLY"
              ? [getAction({ type: "DRAFT_EMAIL" })]
              : []),
          ],
          r.name,
        ),
        id: crypto.randomUUID(),
        emailAccountId: "sample",
        systemType: type,
        runOnThreads: r.runOnThreads,
      };
    });
    const imported = importMailboxRules({ rules: [], since: {} }, rows)!;
    const messages = [
      [
        "Morgan <morgan@example.org>",
        "Review the packaging",
        "Jamie, could you please review the attached carton design and send me your sign-off by Friday? Thank you, Morgan",
      ],
      [
        "Store <noreply@shop.example.org>",
        "Payment received",
        "Automated receipt for payment of $48.32 for order 43025. Your card has been charged. Retain this receipt for your records. No reply is needed.",
      ],
      [
        "Anya <anya@example.org>",
        "Planning call",
        "Hi Jamie, would 4pm on Monday work for a meeting with the design team? Please confirm by email. Thanks, Anya",
      ],
    ];
    const mailbox = "Jamie <jamie@example.org>";
    const steps = await planEvents(
      "synthetic",
      { ...imported, enabled: true, revision: "sample" },
      messages.map(([from, title, text], i) => ({
        trigger: "mail.inbox" as const,
        item: {
          id: String(i),
          title,
          text,
          account: mailbox,
          mailboxId: "sample",
          direction: "Incoming",
          mailStage: "Live",
          thread: "New or continuing",
        },
        evidence: {
          context: JSON.stringify({
            mailbox,
            current: { from, to: mailbox, subject: title, content: text },
            previousNewestFirst: [],
          }),
        },
      })),
      Date.now(),
      true,
    );
    const actions = (id: string) =>
      steps.filter((s) => s.item.id === id).map((s) => s.action);
    expect(actions("0")).toEqual(
      expect.arrayContaining([
        { kind: "mail.label", label: "To Reply" },
        expect.objectContaining({ kind: "mail.draftReply" }),
      ]),
    );
    expect(actions("1").map((a) => a.label)).toContain("Receipt");
    const exclusiveLabels = new Set(
      imported.rules
        .filter((r) => r.matchPolicy === "first")
        .flatMap((r) =>
          r.actions.filter((a) => a.kind === "mail.label").map((a) => a.label),
        ),
    );
    expect(
      actions("1").some((a) => exclusiveLabels.has(a.label) || a.threadDraft),
    ).toBe(false);
    expect(actions("2").map((a) => a.label)).toEqual(
      expect.arrayContaining(["Calendar", "To Reply"]),
    );
    expect(
      actions("2").filter((a) => exclusiveLabels.has(a.label)),
    ).toHaveLength(1);
  }, 125_000);
  it("proposes a current-inbox rule with an action on another tab", async () => {
    const rule = await draftWorkspaceRule(
      "synthetic",
      "mail",
      "In this mailbox only, create a new note for each incoming invoice using the subject and the text of that email.",
    );
    expect(rule.trigger).toBe("mail.inbox");
    expect(rule.filters).toContainEqual({
      field: "direction",
      operator: "equals",
      value: "Incoming",
    });
    expect(rule.actions.map((a) => a.kind)).toEqual(["notes.create"]);
  }, 125_000);
});
