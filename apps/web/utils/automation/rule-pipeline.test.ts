import { describe, it, expect } from "vitest";
import {
  commandDefaults,
  workflowSchema,
  expand,
  newAction,
} from "./workspace";
import { upgradeRule } from "./upgrade";
import { matchTextRule } from "./activation";
import { resolveOperationInput } from "./operation-input";

describe("composable rules", () => {
  it("makes a reply an ordinary writing prompt with a return destination", () => {
    const match = matchTextRule("/draft reply in German", commandDefaults)!;
    expect(match.argument).toBe("reply in German");
    expect(match.rule).toMatchObject({
      promptSteps: ["write"],
      historyLimit: 50,
      actions: [{ kind: "general.input", text: "{text}" }],
    });
    expect(match.rule.prompt).toBeTruthy();
    expect(workflowSchema.parse(match.rule)).toEqual(match.rule);
  });
  it("keeps personalized commands and disabled states when opening an existing book", () => {
    const original = {
      id: "custom-7",
      name: "Warm reply",
      enabled: false,
      trigger: "messages.hotkey",
      command: "Ctrl+Alt+Y",
      filters: [],
      actions: [{ kind: "messages.reply", text: "Write in Spanish", limit: 7 }],
    };
    const migrated = upgradeRule(original);
    expect(migrated).toMatchObject({
      ...original,
      prompt: "Write in Spanish",
      promptSteps: ["write"],
      historyLimit: 7,
      actions: [newAction("general.input")],
    });
    expect(upgradeRule(migrated)).toEqual(migrated);
    expect(workflowSchema.parse(migrated)).toEqual(migrated);
  });
  it("keeps explicit conversation destinations and step order on an automatic rule", () => {
    const original = {
      id: "a",
      name: "Prepare",
      enabled: true,
      trigger: "notes.created",
      filters: [],
      prompt: "A project update",
      actions: [
        { kind: "messages.reply", target: "chosen", text: "Short", limit: 3 },
        {
          kind: "tasks.followup",
          minutes: 90,
          title: "Follow up",
          text: "{text}",
        },
      ],
    };
    const migrated = workflowSchema.parse(upgradeRule(original));
    expect(migrated.prompt).toBe(original.prompt);
    expect(migrated.actions).toMatchObject([
      {
        kind: "messages.text",
        target: "chosen",
        transform: { prompt: "Short", historyLimit: 3 },
      },
      { kind: "tasks.create", minutes: 90 },
    ]);
  });
  it("rejects steps that refer to a future result before any action can run", () => {
    const rule = commandDefaults[0];
    const display = (text: string) => ({ kind: "general.show", text });
    for (const actions of [
      [display("{result.name}")],
      [display("{title}"), display("{steps.2.text}")],
      [display("{title}"), display("{steps.0}")],
      [
        {
          kind: "general.operation",
          approved: true,
          operation: { name: "contacts.search", input: '{"query":"{result}"}' },
        },
      ],
    ])
      expect(workflowSchema.safeParse({ ...rule, actions }).success).toBe(
        false,
      );
    expect(
      workflowSchema.parse({
        ...rule,
        actions: [display("{title}"), display("{steps.1.title} {result}")],
      }).actions,
    ).toHaveLength(2);
  });
  it("keeps input and output distinct, never re-expands content and passes typed results between steps", () => {
    const event = {
      id: "event",
      title: "New",
      text: 'One "{email}"\nTwo',
      sourceText: "Original text",
      email: "person@example.org",
      argument: "Instructions",
      steps: [{ items: [{ count: 2, label: "Test" }] }],
    };
    expect(expand("{sourceText} {argument} {text}", event)).toBe(
      'Original text Instructions One "{email}"\nTwo',
    );
    expect(
      resolveOperationInput(
        '{"text":"{text}","n":"{result.items.0.count}","other":"{steps.1.items.0.label}!"}',
        event,
      ),
    ).toEqual({ text: event.text, n: 2, other: "Test!" });
    expect(() =>
      resolveOperationInput('{"id":"{result.missing}"}', event),
    ).toThrow();
    expect(() =>
      resolveOperationInput('{"id":"{result.constructor}"}', event),
    ).toThrow();
  });
});

it("lets a skill accept extra words when the user enables it, while existing defaults keep their command boundaries", () => {
  const rule = commandDefaults[1];
  expect(matchTextRule("/invite use the second date", [rule])).toBeNull();
  expect(
    matchTextRule("/invite use the second date", [{ ...rule, arguments: true }])
      ?.argument,
  ).toBe("use the second date");
});
