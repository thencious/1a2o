import { describe, expect, it, vi } from "vitest";
import { createScopedLogger } from "@/utils/logger";
import { draftWorkspaceRule } from "@/utils/automation/draft-rule";
import {
  commandDefaults,
  newAction,
  workflowSchema,
} from "@/utils/automation/workspace";
import { matchLocalRules } from "@/utils/automation/match-batch";
import { defaultRules } from "@/utils/automation/local-rules";
import { inferPrompt } from "@/utils/automation/infer-prompt";
import { prepareRuleSave } from "@/utils/automation/prompt-review";
import { preparePrompt } from "@/utils/automation/prepare";
import { resolveOperationInput } from "@/utils/automation/operation-input";
import { beeperSend } from "@/utils/actions/beeper.validation";

// Synthetic data only. Exercise the real gateway without fetching a mailbox,
// writing the user's rule book or executing any external action.
vi.mock("server-only", () => ({}));
vi.mock("@/utils/ai-routing/text-route", () => ({
  textActionRoute: async () => ({ provider: "free" }),
}));
vi.mock("@/utils/automation/context", () => ({
  conversationContext: async () => [
    {
      speaker: "participant",
      name: "Alex",
      text: "Can you confirm the sample number for pickup?",
    },
    { speaker: "me", text: "I will check." },
    {
      speaker: "participant",
      name: "Alex",
      text: "Please include its reference when you reply.",
    },
  ],
  tabContext: async () => ({}),
}));
const enabled =
  process.env.RUN_AI_TESTS === "true" &&
  !!process.env.OPENROUTER_API_KEY &&
  process.env.OPENROUTER_BASE_URL === "http://127.0.0.1:3010/api/v1";
const logger = createScopedLogger("rule-output-regression");
const sample = {
  id: "event",
  title: "Alex",
  chatId: "synthetic",
  timezone: "America/Los_Angeles",
  now: "2026-12-01T12:00:00Z",
  text: "Please include its reference when you reply.",
};

describe.runIf(enabled)("Live workspace rule prompts", () => {
  it("creates a custom rewrite command using the real function inventory and returns it to the original composer", async () => {
    const { functionCatalog } = await import(
      "@/utils/automation/operation-service"
    );
    const user = "synthetic-owner";
    const draft = await draftWorkspaceRule(
      user,
      "messages",
      "When I type /polish followed by text, rewrite only that text in a friendly tone and put the result back in the same editable input. Don't send anything or open any other screen.",
      functionCatalog(user, logger),
    );
    const rule = workflowSchema.parse(prepareRuleSave(draft));
    expect(rule).toMatchObject({
      trigger: "messages.command",
      command: "/polish",
      enabled: false,
      promptReview: { state: "pending", enable: true },
      arguments: true,
    });
    expect(rule.prompt?.length).toBeGreaterThan(5);
    expect(rule.actions).toEqual([{ kind: "general.input", text: "{text}" }]);
    expect(await inferPrompt(user, rule)).toEqual({ steps: ["write"] });
  }, 200_000);
  it.each([
    [
      "Only messages that request a price quote.",
      { steps: ["match"], matchPolicy: "all" },
    ],
    [
      "Pedidos sin clasificar que no encajen en las demás categorías.",
      { steps: ["match"], matchPolicy: "all" },
    ],
    [
      "Only if this is a quote, write a single sentence.",
      { steps: ["match", "write"], matchPolicy: "all" },
    ],
    ["Resume este mensaje en una sola frase.", { steps: ["write"] }],
    [
      "If this is an unpaid invoice, summarize the outstanding amount and due date.",
      { steps: ["match", "write"] },
    ],
    ["If the message is about…", { state: "unclear" }],
  ] as const)(
    "infers the steps for the same action from the prompt %s",
    async (prompt, expected) => {
      const rule = workflowSchema.parse(
        prepareRuleSave({
          id: "test",
          enabled: true,
          name: "Notes from messages",
          trigger: "messages.received",
          filters: [],
          prompt,
          actions: [newAction("notes.create")],
        }),
      );
      expect(await inferPrompt("synthetic-owner", rule)).toMatchObject(
        expected,
      );
    },
    100_000,
  );
  it.each([
    [newAction("notes.create"), "all"],
    [{ kind: "messages.label", label: "Orders" }, "first"],
  ] as const)(
    "limits exclusive category priority to label actions for %s",
    async (action, matchPolicy) => {
      const rule = workflowSchema.parse(
        prepareRuleSave({
          id: "category",
          enabled: true,
          name: "Orders",
          trigger: "messages.received",
          filters: [],
          prompt:
            "Choose exactly one matching category for each message. This category covers orders.",
          actions: [action],
        }),
      );
      expect(await inferPrompt("synthetic-owner", rule)).toEqual({
        steps: ["match"],
        matchPolicy,
      });
    },
    100_000,
  );
  it("honors a renamed category for unmatched items alongside overlapping ordinary categories", async () => {
    const rules = [
      {
        ...defaultRules("messages")[3],
        id: "triage",
        name: "Set aside",
        label: "Review",
      },
      {
        ...defaultRules("messages")[0],
        id: "quotes",
        condition: "Requests for product quotations",
        label: "Pricing",
      },
      {
        ...defaultRules("messages")[1],
        id: "bikes",
        condition: "Bicycles or cycling equipment",
        label: "Cycling",
      },
    ];
    const result = await matchLocalRules(
      "messages",
      rules,
      [
        {
          id: "two",
          title: "Quotation",
          text: "Please quote the price for twenty bicycles.",
          version: "1",
        },
        {
          id: "one",
          title: "Plans",
          text: "See you tomorrow for dinner at the restaurant.",
          version: "1",
        },
      ],
      true,
      "synthetic-owner",
    );
    expect(result.get("two")?.labels).toEqual(["Pricing", "Cycling"]);
    expect(result.get("one")?.labels).toEqual(["Review"]);
  }, 140_000);
  it("returns editable text from conversation context and the user's instructions", async () => {
    const result = await preparePrompt(commandDefaults[2], {
      ...sample,
      argument: "Confirm the sample reference AX-974 in a short reply.",
    })!("synthetic-owner", logger);
    expect(result?.text).toContain("AX-974");
    const mapped = resolveOperationInput(
      '{"text":"{text}","chatId":"{chatId}","requestId":"{requestId}"}',
      { ...result!, requestId: crypto.randomUUID() },
    );
    expect(beeperSend.parse(mapped).text).toBe(result?.text);
  }, 100_000);
  it("separates a local delivery time from the editable message in one prompt", async () => {
    const result = await preparePrompt(
      {
        ...commandDefaults[2],
        historyLimit: 0,
        prompt:
          "Write only the requested message in text. Extract the separate local delivery time.",
        actions: [
          { ...newAction("general.show"), text: "{ai.localTime} {text}" },
        ],
      },
      {
        ...sample,
        argument:
          "On January 12, 2027 at 4:30 PM local time send the message exactly as written: AX-974",
      },
    )!("synthetic-owner", logger);
    expect(result).toMatchObject({
      text: "AX-974",
      ai: { localTime: "2027-01-12T16:30" },
    });
  }, 100_000);
});
