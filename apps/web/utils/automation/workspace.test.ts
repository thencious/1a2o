import {
  createRuleBody,
  importRulesBody,
} from "@/utils/actions/rule.validation";
import {
  getRuleFormActionState,
  buildPersistedRuleActions,
} from "@/app/(app)/[emailAccountId]/assistant/ruleFormActions";
import { ruleIntegrationLabel } from "@/utils/automation/mail-action";
import { describe, expect, it } from "vitest";
import { supportsFilter } from "./workspace";
import { uncheckedItems } from "./checklist";
import {
  matchingMessageCommands,
  resolveMessageCommand,
} from "@/utils/messages/commands";
import {
  commandPrompts,
  commandPrompt,
} from "@/utils/messages/command-prompts";
import {
  newAction,
  expand,
  commandDefaults,
  saveWorkflows,
  workflowSchema,
  matchesFilters,
} from "./workspace";
import {
  encodeWorkspaceAction,
  decodeWorkspaceAction,
  mailActionProblem,
} from "./mail-action";
import {
  saveLocalRules,
  defaultRules,
  resolveRuleChoices,
} from "./local-rules";
import { blankWorkflow } from "./examples";

describe("editable message commands", () => {
  it("keeps the original context lengths, AI instructions and send-later behavior", () => {
    const [add, invite, draft, later] = commandDefaults.map(
      (r) => r.actions[0],
    );
    expect(add).toMatchObject({
      kind: "contacts.save",
      fromPrompt: true,
      includeProfiles: true,
    });
    expect(commandDefaults[0]).toMatchObject({
      format: "contacts",
      historyLimit: 100,
      prompt: commandPrompts["contacts.extract"],
    });
    expect(commandDefaults[1]).toMatchObject({
      format: "invitation",
      historyLimit: 50,
      prompt: commandPrompts["calendars.invite"],
    });
    expect(invite).toMatchObject({
      kind: "calendars.invite",
      fallback: "May I have your email for a meeting invite?",
    });
    expect(draft).toEqual({ kind: "general.input", text: "{text}" });
    expect(commandDefaults[2]).toMatchObject({
      historyLimit: 50,
      promptSteps: ["write"],
    });
    expect(later).toEqual({ kind: "messages.later", minutes: 60 });
    for (const kind of Object.keys(
      commandPrompts,
    ) as (keyof typeof commandPrompts)[]) {
      expect(commandPrompt(kind, commandPrompts[kind])).toBe(
        commandPrompts[kind],
      );
    }
    expect(commandDefaults[2].prompt).toContain("next message");
    expect(resolveMessageCommand("/invite a question")).toBeNull();
    expect(resolveMessageCommand("/drafting")).toBeNull();
    expect(resolveMessageCommand("notes /add")).toBeNull();
  });
  it("uses custom names for autocomplete and invocation, preserving message quotes and line breaks", () => {
    const rules = commandDefaults.map((r) =>
      r.command === "/later"
        ? {
            ...r,
            command: "/defer",
            actions: [{ ...r.actions[0], minutes: 15 }],
          }
        : { ...r, enabled: false },
    );
    expect(matchingMessageCommands("/", rules).map((c) => c.command)).toEqual([
      "/defer",
    ]);
    expect(
      resolveMessageCommand('/Defer "hello"\nthanks', rules),
    ).toMatchObject({ argument: '"hello"\nthanks', action: { minutes: 15 } });
    expect(resolveMessageCommand("/later", rules)).toBeNull();
    expect(resolveMessageCommand("/draft", rules)?.rule.enabled).toBe(false);
  });
  it("rejects duplicate names after normalization, invalid delays and commands in other tabs", () => {
    const settings = {
      domain: "messages",
      revision: "initial",
      enabled: true,
      rules: commandDefaults,
    };
    expect(saveWorkflows.safeParse(settings).success).toBe(true);
    expect(
      saveWorkflows.safeParse({ ...settings, domain: "contacts" }).success,
    ).toBe(false);
    expect(
      saveWorkflows.safeParse({
        ...settings,
        rules: [
          ...commandDefaults,
          { ...commandDefaults[0], id: "copy", command: "/ADD" },
        ],
      }).success,
    ).toBe(false);
    expect(
      workflowSchema.safeParse({
        ...commandDefaults[3],
        actions: [{ kind: "messages.later", minutes: 0 }],
      }).success,
    ).toBe(false);
  });
});

describe("cross-tab configuration", () => {
  it("round trips local action data in mail rules without interpreting text as executable instructions", () => {
    const action = {
      ...newAction("notes.create"),
      text: '{title} "hello"\n{text}',
    };
    const stored = encodeWorkspaceAction(action);
    expect(mailActionProblem(stored)).toBeUndefined();
    expect(decodeWorkspaceAction(JSON.parse(JSON.stringify(stored)))).toEqual(
      action,
    );
    expect(
      decodeWorkspaceAction({ ...stored, integrationToolName: "agents.send" }),
    ).toBeNull();
    expect(
      decodeWorkspaceAction({ ...stored, integrationArgs: { config: "{" } }),
    ).toBeNull();
    expect(
      mailActionProblem(encodeWorkspaceAction(newAction("messages.text"))),
    ).toBeTruthy();
  });
  it("allows both labels and cross-tab actions, or just actions, without changing old label records", () => {
    const rules = defaultRules("messages");
    const item = { id: "item", title: "Hi", text: "Hi", version: "1" };
    const raw = { results: [{ id: "item", ruleIds: [rules[0].id] }] };
    const config = { domain: "messages", revision: "1", enabled: true, rules };
    expect(resolveRuleChoices(raw, rules, [item]).get(item.id)?.label).toBe(
      "Business",
    );
    const followup = {
      ...rules[0],
      steps: [{ ...newAction("tasks.create"), minutes: 1440 }],
    };
    expect(
      saveLocalRules.safeParse({ ...config, rules: [followup] }).success,
    ).toBe(true);
    const only = saveLocalRules.parse({
      ...config,
      rules: [{ ...followup, action: "actions" }],
    });
    expect(
      resolveRuleChoices(raw, only.rules, [item]).get(item.id)?.label,
    ).toBeNull();
    expect(
      saveLocalRules.safeParse({
        ...config,
        rules: [{ ...followup, steps: [newAction("contacts.save")] }],
      }).success,
    ).toBe(true);
  });
  it("requires explicit send authorization and blocks agent feedback loops", () => {
    const draft = { ...blankWorkflow("agents"), name: "Daily briefing" };
    const send = {
      ...newAction("agents.send"),
      target: "demo",
      text: "Summarize my meetings.",
    };
    expect(
      workflowSchema.safeParse({ ...draft, actions: [send] }).success,
    ).toBe(false);
    const manual = { ...draft, actions: [{ ...send, approved: true }] };
    expect(workflowSchema.safeParse(manual).success).toBe(true);
    expect(
      workflowSchema.safeParse({ ...manual, trigger: "agents.completed" })
        .success,
    ).toBe(false);
    expect(
      workflowSchema.safeParse({ ...manual, trigger: "agents.waiting" })
        .success,
    ).toBe(false);
    expect(
      workflowSchema.safeParse({
        ...manual,
        trigger: "notes.created",
        actions: [{ ...send, approved: true, text: "{text}" }],
      }).success,
    ).toBe(false);
  });
  it("matches every filter and interpolates field values only once", () => {
    const rule = workflowSchema.parse({
      ...blankWorkflow("notes"),
      name: "Product updates",
      filters: [
        { field: "any", operator: "contains", value: "DEMO" },
        { field: "title", operator: "excludes", value: "internal" },
      ],
    });
    const item = {
      id: "event",
      title: "Launch",
      text: "Demo of {sender}",
      sender: "Sender",
    };
    expect(matchesFilters(rule, item)).toBe(true);
    expect(matchesFilters(rule, { ...item, title: "Internal" })).toBe(false);
    expect(expand("Hi {title} · {text}", item)).toBe(
      "Hi Launch · Demo of {sender}",
    );
  });
});

it("recognizes real checklist entries, including nested tasks, without copying completed items or code examples", () => {
  expect(
    uncheckedItems(
      [
        "# Trip",
        "- [ ] Book a room",
        "- [x] Pack",
        "  * [ ] Check the hotel",
        "- [ ] Book a room",
        "- [ ] ",
        "~~~md",
        "- [ ] Sample",
        "~~~",
      ].join("\n"),
    ),
  ).toEqual(["Book a room", "Check the hotel"]);
});

it("keeps a cross-tab action intact through the Mail editor and prevents importing an executable destination", () => {
  const action = { ...newAction("tasks.create"), minutes: 1440 };
  const step = {
    id: "rule-step",
    type: "INTEGRATION",
    ...encodeWorkspaceAction(action),
  };
  const rule = createRuleBody.parse({
    name: "Track orders",
    conditions: [{ type: "STATIC", subject: "order" }],
    actions: [step, { type: "ARCHIVE" }],
  });
  const { actions } = getRuleFormActionState({
    actions: rule.actions,
    webhookActionsEnabled: true,
  });
  const saved = buildPersistedRuleActions({
    formActions: actions,
    originalActions: rule.actions,
    includeDigestAction: false,
    notifyMessagingChannelId: null,
    webhookActionsEnabled: true,
  });
  const destination = saved.find((row) => row.type === "INTEGRATION")!;
  expect(decodeWorkspaceAction(destination)).toEqual(action);
  expect(destination.id).toBe("rule-step");
  expect(ruleIntegrationLabel(destination)).toBe("Create task");
  expect(saved.some((row) => row.type === "ARCHIVE")).toBe(true);
  expect(
    importRulesBody.safeParse({
      rules: [{ name: "Unsafe import", subject: "order", actions: [step] }],
    }).success,
  ).toBe(false);
});

describe("filters for available fields", () => {
  it.each([
    "tasks.created",
    "notes.changed",
    "agents.waiting",
  ] as const)("offers only fields supplied by %s", (trigger) => {
    for (const field of ["sender", "email", "network", "account"])
      expect(supportsFilter(trigger, field)).toBe(false);
    expect(supportsFilter(trigger, "text")).toBe(true);
  });
  it("requires an actual field value even for a negative condition", () => {
    const rule = {
      ...blankWorkflow("contacts"),
      filters: [
        {
          field: "email" as const,
          operator: "excludes" as const,
          value: "@internal.example",
        },
      ],
    };
    const item = { id: "person", title: "Alex", text: "" };
    expect(matchesFilters(rule, item)).toBe(false);
    expect(matchesFilters(rule, { ...item, email: "  " })).toBe(false);
    expect(
      matchesFilters(rule, { ...item, email: "alex@mobile.example" }),
    ).toBe(true);
    expect(
      matchesFilters(rule, { ...item, email: "alex@INTERNAL.example" }),
    ).toBe(false);
    expect(supportsFilter("contacts.created", "email")).toBe(true);
    expect(supportsFilter("mail.inbox", "sender")).toBe(true);
    expect(supportsFilter("messages.received", "network")).toBe(true);
    expect(supportsFilter("messages.received", "email")).toBe(false);
    expect(supportsFilter("calendars.created", "sender")).toBe(false);
  });
});
