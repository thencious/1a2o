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
    expect(add).toMatchObject({ kind: "contacts.extract", limit: 100 });
    expect(invite).toMatchObject({
      kind: "calendars.invite",
      limit: 50,
      fallback: "May I have your email for a meeting invite?",
    });
    expect(draft).toMatchObject({ kind: "messages.reply", limit: 50 });
    expect(later).toEqual({ kind: "messages.later", minutes: 60 });
    for (const kind of Object.keys(
      commandPrompts,
    ) as (keyof typeof commandPrompts)[]) {
      expect(commandPrompt(kind, newAction(kind).text)).toBe(
        commandPrompts[kind],
      );
    }
    expect(commandPrompt("messages.reply", "Prefer short replies")).toContain(
      "Prefer short replies",
    );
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
      mailActionProblem(encodeWorkspaceAction(newAction("messages.reply"))),
    ).toBeTruthy();
  });
  it("allows both labels and cross-tab actions, or just actions, without changing old label records", () => {
    const rules = defaultRules("messages");
    const item = { id: "item", title: "Hi", text: "Hi", version: "1" };
    const raw = { results: [{ id: "item", ruleId: rules[0].id }] };
    const config = { domain: "messages", revision: "1", enabled: true, rules };
    expect(resolveRuleChoices(raw, rules, [item]).get(item.id)?.label).toBe(
      "Business",
    );
    const followup = { ...rules[0], steps: [newAction("tasks.followup")] };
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
        rules: [{ ...followup, steps: [newAction("contacts.extract")] }],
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
  const action = newAction("tasks.followup");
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
  expect(ruleIntegrationLabel(destination)).toBe("Create follow-up");
  expect(saved.some((row) => row.type === "ARCHIVE")).toBe(true);
  expect(
    importRulesBody.safeParse({
      rules: [{ name: "Unsafe import", subject: "order", actions: [step] }],
    }).success,
  ).toBe(false);
});
