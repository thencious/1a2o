import { describe, it, expect } from "vitest";
import { legacyTaskRules } from "./legacy-task-rules.fixture";
import { commandDefaults, newAction, workflowSchema } from "./workspace";
import { synchronizedRule, upgradePrompt } from "./upgrade";
import { prepareRuleSave } from "./prompt-review";
import { defaultRules } from "./local-rules";
import {
  changeRuleActions,
  defaultEditorRule,
  promptSummary,
  triggerSummary,
  switchTrigger,
  updateEditorRule,
  workflowValue,
} from "./rule-editor";
import { triggerHelp } from "./rule-help";
import { matchingMessageCommands } from "@/utils/messages/commands";

describe("one rule editor", () => {
  it("upgrades only the original exclusive classifiers, preserving customized rules and priorities", () => {
    let rules = defaultRules("messages").map((r) =>
      synchronizedRule("messages", r),
    );
    const customized = {
      ...rules[1],
      prompt: "Conversations with the project team",
      enabled: false,
    };
    rules[1] = customized;
    rules[3].prompt =
      "Fallback: use only when none of the preceding enabled rules matches or context is insufficient.";
    for (const rule of rules)
      Object.assign(rule, { promptMode: "first", matchPolicy: undefined });
    rules = rules.map((rule) => upgradePrompt("messages", rule));
    expect(rules.map((r) => r.matchPolicy)).toEqual([
      "all",
      "first",
      "all",
      "all",
    ]);
    expect(rules[1]).toMatchObject({
      prompt: customized.prompt,
      enabled: false,
    });
    expect(rules[3].prompt).toBe(defaultRules("messages")[3].condition);
    expect(rules[3].promptSteps).toEqual(["match"]);
    const saved = rules.map((r) => workflowSchema.parse(r));
    rules = rules.map((rule) => upgradePrompt("messages", rule));
    expect(rules).toEqual(saved);
  });
  it("preserves a conditional writer and a deferred review without interpreting them again", () => {
    const base = {
      ...commandDefaults[2],
      promptSteps: undefined,
      promptMode: "both",
    };
    const updated = upgradePrompt("messages", base);
    expect(updated).not.toHaveProperty("promptMode");
    expect(updated.promptSteps).toEqual(["match", "write"]);
    expect(prepareRuleSave(updated, updated).promptReview).toBeUndefined();
    const waiting = upgradePrompt("messages", {
      ...base,
      enabled: false,
      promptReview: {
        state: "unclear",
        token: crypto.randomUUID(),
        enable: true,
      },
    });
    expect(waiting.promptSteps).toBeUndefined();
    expect(workflowSchema.parse(waiting)).toMatchObject({
      enabled: false,
      promptReview: { state: "unclear", enable: true },
    });
    expect(upgradePrompt("messages", waiting)).toEqual(waiting);
  });
  it("preserves classifier order, disabled states and cross-tab steps", () => {
    const messages = defaultRules("messages");
    messages[1].enabled = false;
    messages[0].steps = [newAction("notes.create")];
    const migrated = messages.map((r) =>
      workflowSchema.parse(synchronizedRule("messages", r)),
    );
    expect(migrated.map((r) => r.id)).toEqual(messages.map((r) => r.id));
    expect(migrated[1].enabled).toBe(false);
    expect(migrated[0].actions.map((a) => a.kind)).toEqual([
      "messages.label",
      "notes.create",
    ]);
  });
  it("keeps task actions as regular steps on every trigger", () => {
    for (const pref of legacyTaskRules()) {
      const action = newAction(`tasks.${pref.action}`);
      if (pref.action === "tomorrow") action.value = 4;
      if (pref.action === "instruction") action.text = pref.condition;
      const original = {
        ...defaultEditorRule("tasks"),
        name: pref.name,
        actions: [action],
      };
      const command = workflowSchema.parse(
        workflowValue({
          ...switchTrigger(original, "tasks.hotkey"),
          command: "Ctrl+Alt+Q",
        }),
      );
      expect(switchTrigger(command, "tasks.created").actions).toEqual([action]);
    }
  });
  it("preserves order when multiple rules change triggers in place", () => {
    const rules = defaultRules("messages").map((r) =>
      synchronizedRule("messages", r),
    );
    rules[1].actions.push(newAction("tasks.create"));
    rules[1].enabled = false;
    const moved = rules.map((rule, i) =>
      i < 2
        ? workflowSchema.parse({
            ...switchTrigger(rule, "messages.command"),
            command: `action-${i}`,
          })
        : rule,
    );
    const restored = moved.map((rule) => ({
      ...switchTrigger(rule, "messages.received"),
      matchPolicy: rule.matchPolicy ?? ("all" as const),
    }));
    expect(JSON.parse(JSON.stringify(restored))).toEqual(rules);
  });
  it("keeps the same prompt strategy and label when adding and removing filters", () => {
    const original = {
      ...defaultRules("messages")[0],
      steps: [newAction("tasks.create")],
    };
    const rule = synchronizedRule("calendars", original);
    const filtered = updateEditorRule(rule, {
      filters: [{ field: "title", operator: "contains", value: "Planning" }],
    });
    const stored = workflowSchema.parse(workflowValue(filtered));
    expect(stored.actions.map((a) => a.kind)).toEqual([
      "calendars.label",
      "tasks.create",
    ]);
    expect(stored.matchPolicy).toBe("all");
    expect(updateEditorRule(stored, { filters: [] })).toEqual(rule);
    const timed = switchTrigger(rule, "calendars.scheduled");
    const target = switchTrigger(
      { ...timed, actions: [{ ...timed.actions[0], target: "another-event" }] },
      "calendars.created",
    );
    expect(target.matchPolicy).toBe("all");
    expect(target.actions[0].target).toBe("another-event");
  });
  it("keeps writing instructions independent of the selected text destination", () => {
    const rule = {
      ...switchTrigger(defaultEditorRule("messages"), "messages.command"),
      name: "Send summary",
      command: "!recap",
      prompt: "Write a one-sentence answer",
    };
    const changed = updateEditorRule(
      rule,
      changeRuleActions(rule, [newAction("general.input")]),
    );
    const stored = workflowSchema.parse(
      workflowValue(prepareRuleSave(changed)),
    );
    expect(stored.actions[0].text).not.toBe(rule.prompt);
    expect(stored.prompt).toBe(rule.prompt);
    expect(stored.actions[0].text).toBe("{text}");
    expect(promptSummary(stored)).toBe(rule.prompt);
  });
  it.each([
    ["contacts.save", "contacts"],
    ["calendars.invite", "invitation"],
    ["tasks.analyze", "task"],
  ] as const)("derives the required result for %s without asking for its type", (kind, format) => {
    const rule = {
      ...commandDefaults[2],
      prompt: "Only for work conversations, extract the details.",
      actions: [
        {
          ...newAction(kind),
          transform: undefined,
          fromPrompt: kind === "contacts.save",
          target: kind === "tasks.analyze" ? "picked-task" : undefined,
        },
        newAction("general.show"),
      ],
    };
    const saved = prepareRuleSave(rule);
    expect(workflowSchema.parse(saved)).toMatchObject({
      enabled: false,
      format,
      prompt: rule.prompt,
      promptReview: { state: "pending" },
    });
    const separate = prepareRuleSave({
      ...rule,
      actions: [
        { ...rule.actions[0], transform: { prompt: "Extract the details" } },
      ],
    });
    expect(separate.format).toBeUndefined();
    expect(workflowSchema.parse(separate).actions[0].transform).toMatchObject({
      format,
    });
  });
  it("keeps a shared output separate from subsequent instructions, even when the second action has a different output", () => {
    const saved = prepareRuleSave({
      ...commandDefaults[0],
      actions: [
        { kind: "contacts.save", fromPrompt: true },
        {
          ...newAction("calendars.invite"),
          transform: { prompt: "Use the contacts to draft an invite" },
        },
      ],
    });
    const checked = workflowSchema.parse(saved);
    expect(checked.format).toBe("contacts");
    expect(checked.actions[1].transform?.format).toBe("invitation");
    expect(
      workflowSchema.safeParse({
        ...checked,
        actions: [
          checked.actions[0],
          { ...checked.actions[1], transform: undefined },
        ],
      }).success,
    ).toBe(false);
  });
  it("keeps personalized instructions when reassigning a command to a shortcut and back", () => {
    const reply = {
      ...commandDefaults[2],
      prompt: "In Spanish",
      historyLimit: 5,
    };
    const hotkey = {
      ...switchTrigger(reply, "messages.hotkey"),
      command: "Ctrl+Alt+Q",
    };
    const typed = {
      ...switchTrigger(hotkey, "messages.command"),
      command: "respuesta rápida",
    };
    expect(typed.actions).toEqual(reply.actions);
    expect(typed.command).toBe("respuesta rápida");
    expect(typed.prompt).toBe("In Spanish");
    expect(typed.historyLimit).toBe(5);
    expect(workflowSchema.safeParse(typed).success).toBe(true);
    expect(
      matchingMessageCommands("/task", [
        { ...reply, command: "/tasker" },
        { ...reply, command: "/task" },
      ])[0].command,
    ).toBe("/task");
  });
  it("never carries permission to send into a changed agent trigger", () => {
    const manual = {
      ...defaultEditorRule("agents"),
      name: "Brief",
      actions: [
        {
          ...newAction("agents.send"),
          target: "thread",
          approved: true,
          text: "Review tasks",
        },
      ],
    };
    const key = switchTrigger(manual, "agents.hotkey");
    expect(key.actions[0].approved).toBe(false);
    expect(switchTrigger(manual, "agents.completed").actions[0]).toMatchObject({
      kind: "agents.draft",
      approved: false,
    });
  });
});

it("starts blank typed rules with insertion, and preserves deliberately configured actions", () => {
  const initial = defaultEditorRule("messages");
  const typed = switchTrigger(initial, "messages.command", true);
  expect(typed).toMatchObject({
    actions: [{ kind: "general.input", text: "{text}" }],
  });
  const existing = {
    ...typed,
    trigger: "messages.received" as const,
    command: undefined,
    actions: [newAction("messages.text")],
  };
  expect(switchTrigger(existing, "messages.hotkey").actions).toEqual(
    existing.actions,
  );
});
it("requires a new approval for a dependent action when an earlier step changes", () => {
  const lookup = {
    ...newAction("general.operation"),
    operation: { name: "contacts.search", input: "{}" },
    approved: true,
  };
  const send = {
    ...newAction("general.operation"),
    operation: { name: "messages.send", input: '{"text":"{result.text}"}' },
    approved: true,
  };
  const draft = { ...commandDefaults[2], actions: [lookup, send] };
  expect(
    updateEditorRule(draft, { actions: [{ ...lookup, approved: false }, send] })
      .actions[1].approved,
  ).toBe(false);
  expect(
    updateEditorRule(draft, { historyLimit: 10 }).actions.map(
      (a) => a.approved,
    ),
  ).toEqual([false, false]);
});

it("requires review if removing an earlier step changes the inputs of an approved action", () => {
  const read = newAction("general.show");
  const send = { ...newAction("general.operation"), approved: true };
  const rule = { ...commandDefaults[0], actions: [read, send] };
  expect(updateEditorRule(rule, { actions: [send] }).actions[0].approved).toBe(
    false,
  );
  expect(
    updateEditorRule(rule, { actions: [{ ...read, text: "New" }, send] })
      .actions[1].approved,
  ).toBe(false);
  expect(
    updateEditorRule(rule, { name: "Changed name" }).actions[1].approved,
  ).toBe(true);
});

describe("trigger explanations", () => {
  it("keeps the explanation in sync when a mailbox trigger changes direction or scope", () => {
    const rule = defaultEditorRule("mail", "inbox-a");
    rule.filters.push({
      field: "thread",
      operator: "equals",
      value: "New or continuing",
    });
    expect(triggerSummary(rule)).toBe(
      "New email · This inbox · New or continuing",
    );
    const incoming = triggerHelp(rule.trigger, rule);
    expect(incoming).toContain("receive");
    expect(incoming).toContain("already ran");

    rule.filters = [
      { field: "direction", operator: "equals", value: "Outgoing" },
      { field: "mailStage", operator: "equals", value: "Live" },
    ];
    expect(triggerSummary(rule)).toBe("Sent email · This inbox · Live");
    const outgoing = triggerHelp(rule.trigger, rule);
    expect(outgoing).toContain("send");
    expect(outgoing).not.toContain("already ran");
    expect(outgoing).toContain("historical");
    rule.filters.push({
      field: "sender",
      operator: "contains",
      value: "shop.example",
    });
    expect(triggerSummary(rule)).toContain("shop.example");
    expect(triggerHelp(rule.trigger, rule)).toContain("filters");
  });

  it("follows the configured binding, argument switch and conversation limit, even after a rename", () => {
    const rule = {
      ...defaultEditorRule("messages"),
      trigger: "messages.command" as const,
      command: "/recap",
      historyLimit: 9,
    };
    const allowed = triggerHelp(rule.trigger, rule);
    expect(allowed).toContain("/recap");
    expect(allowed).toContain("after a space");
    expect(allowed).toContain("9 recent");
    const restricted = triggerHelp(rule.trigger, {
      ...rule,
      command: "catch up",
      arguments: false,
      historyLimit: 0,
    });
    expect(restricted).toContain("catch up");
    expect(restricted).toContain("on its own");
    expect(restricted).not.toMatch(/recent|recap|after a space/);
  });
});

describe("optional cooldown", () => {
  it("uses a single incoming message trigger and leaves newly created rules unlimited", () => {
    const entry = defaultEditorRule("messages");
    expect(entry.trigger).toBe("messages.received");
    expect(entry.cooldownMs).toBeUndefined();
    const value = workflowSchema.parse({
      ...entry,
      name: "Work",
      cooldownMs: 183_845_124,
      actions: [{ kind: "messages.label", label: "Work" }],
    });
    expect(value.cooldownMs).toBe(183_845_124);
    expect(triggerSummary(value)).toBe(
      "New message · 2d 3h 4m 5s 124ms cooldown",
    );
    for (const invalid of [-1, 0.3, Number.MAX_SAFE_INTEGER, "45"]) {
      expect(
        workflowSchema.safeParse({ ...value, cooldownMs: invalid }).success,
      ).toBe(false);
    }
  });
});
