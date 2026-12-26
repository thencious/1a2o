import { describe, expect, it } from "vitest";
import { takesArgument, textArgument } from "./activation";
import {
  commandDefaults,
  domains,
  newAction,
  workflowSchema,
  type Workflow,
} from "./workspace";
import { prepareRuleSave } from "./prompt-review";
import { defaultEditorRule, updateEditorRule } from "./rule-editor";
import { storeGroups } from "./mail-triggers";
import {
  promptScope,
  scopeProblem,
  scopeNotice,
  stepConversation,
} from "./prompt-scope";

describe("context belongs to the prompt", () => {
  it.each(
    domains,
  )("preserves distinct scopes for the rule and its next prompt in %s", (domain) => {
    const trigger = `${domain}.command` as const;
    const rule: Workflow = {
      id: "sample",
      enabled: true,
      name: "Collect",
      trigger,
      command: "collect",
      arguments: true,
      filters: [],
      prompt: "Make a summary",
      promptSteps: ["write"],
      scope: "tab",
      historyLimit: 3,
      context: ["agents"],
      actions: [
        {
          ...newAction("general.input"),
          transform: {
            prompt: "Refine it",
            scope: "item",
            context: ["notes", "tasks"],
          },
        },
      ],
    };
    const saved = workflowSchema.parse(prepareRuleSave(rule, rule));
    expect(promptScope(domain, saved)).toEqual({
      scope: "tab",
      historyLimit: 3,
    });
    expect(saved.actions[0].transform).toEqual(rule.actions[0].transform);
    expect(
      textArgument(rule.command!, "collect keep Names", takesArgument(saved)),
    ).toBe("keep Names");
    const exact = updateEditorRule(saved, { arguments: false });
    expect(
      textArgument(rule.command!, "collect extra", takesArgument(exact)),
    ).toBeNull();
  });

  it.each([
    "lines",
    "messages",
    "thread",
  ])("uses the source for a saved %s range in both prompts", (scope) => {
    const saved = workflowSchema.parse({
      ...commandDefaults[2],
      scope,
      historyLimit: 9,
      actions: [
        {
          ...newAction("general.input"),
          transform: { scope, historyLimit: 3, prompt: "Summarize" },
        },
      ],
    });
    expect(saved.scope).toBe("thread");
    expect(saved.actions[0].transform?.scope).toBe("thread");
    expect(promptScope("mail", saved)).toEqual({
      scope: "emails",
      historyLimit: 9,
    });
    expect(promptScope("messages", saved)).toEqual({
      scope: "lines",
      historyLimit: 9,
    });
    expect(promptScope("mail", saved.actions[0].transform!, true)).toEqual({
      scope: "lines",
      historyLimit: 3,
    });
    expect(promptScope("mail", saved.actions[0].transform!)).toEqual({
      scope: "emails",
      historyLimit: 3,
    });
  });

  it.each([
    "mail.received",
    "mail.sent",
  ] as const)("keeps %s context identical for one mailbox and all inboxes", (trigger) => {
    for (const mailbox of ["box", undefined]) {
      const event = storeGroups([{ trigger, filters: [] }], mailbox);
      const rule: Workflow = {
        ...defaultEditorRule("mail"),
        ...event,
        prompt: "Match orders",
        promptSteps: ["match"],
        actions: [{ kind: "mail.label", label: "Orders" }],
      };
      const expected = { scope: "emails", historyLimit: 8 };
      expect(promptScope("mail", rule)).toEqual(expected);
      expect(
        promptScope("mail", { ...rule, scope: "thread", historyLimit: 8 }),
      ).toEqual(expected);
      expect(promptScope("mail", { ...rule, scope: "item" })).toEqual({
        scope: "item",
      });
      expect(promptScope("mail", { ...rule, promptSteps: ["write"] })).toEqual({
        scope: "item",
      });
    }
  });
  it("shows the bulk labeling warning only if matching needs different evidence", () => {
    const rule: Workflow = {
      ...defaultEditorRule("mail"),
      trigger: "mail.inbox",
      mailboxId: "box",
      prompt: "Find orders",
      promptSteps: ["match"],
      scope: "thread",
      historyLimit: 8,
      actions: [{ kind: "mail.label", label: "Orders" }],
    };
    expect(scopeNotice(rule)).toBeUndefined();
    for (const historyLimit of [undefined, 7, 9, 101])
      expect(scopeNotice({ ...rule, historyLimit })).toMatch(/Bulk/);
    expect(scopeNotice({ ...rule, context: ["notes"] })).toMatch(/Bulk/);
    expect(scopeNotice({ ...rule, scope: "tab" })).toMatch(/Bulk/);
  });

  it("accepts large counts on both prompts while rejecting invalid ranges", () => {
    const rule = {
      ...commandDefaults[2],
      scope: "thread",
      historyLimit: 1200,
      actions: [
        {
          ...newAction("general.input"),
          transform: { prompt: "Refine it", scope: "tab", historyLimit: 230 },
        },
      ],
    };
    const saved = workflowSchema.parse(rule);
    expect(promptScope("messages", saved)).toEqual({
      scope: "lines",
      historyLimit: 1200,
    });
    expect(promptScope("messages", saved.actions[0].transform!)).toEqual({
      scope: "tab",
      historyLimit: 230,
    });
    for (const historyLimit of [0, -1, 2.5, Number.POSITIVE_INFINITY])
      expect(workflowSchema.safeParse({ ...rule, historyLimit }).success).toBe(
        false,
      );
  });

  it("keeps stored history windows when a command is renamed or its destination changes", () => {
    for (const [index, scope, historyLimit] of [
      [0, "lines", 100],
      [1, "lines", 50],
      [2, "lines", 50],
    ] as const) {
      const rule = {
        ...commandDefaults[index],
        id: "other",
        command: "abc",
        actions: [newAction("general.show")],
      };
      expect(promptScope("messages", rule)).toEqual({ scope, historyLimit });
      expect(
        promptScope("messages", {
          ...rule,
          scope: "thread",
          historyLimit: 2,
        }),
      ).toEqual({ scope: "lines", historyLimit: 2 });
      expect(
        promptScope("messages", {
          ...rule,
          scope: "thread",
          historyLimit: undefined,
        }),
      ).toEqual({ scope: "lines" });
      expect(promptScope("messages", { ...rule, historyLimit: 0 })).toEqual({
        scope: "item",
      });
    }
  });
  it("keeps the actual matching window and accepts an explicit item-only override", () => {
    for (const trigger of ["mail.inbox", "messages.received"] as const) {
      const domain = trigger === "mail.inbox" ? "mail" : "messages";
      const rule = {
        trigger,
        promptSteps: ["match" as const],
        matchPolicy: "all" as const,
      };
      expect(promptScope(domain, rule)).toEqual({
        scope: domain === "mail" ? "emails" : "lines",
        historyLimit: 8,
      });
      expect(promptScope(domain, { ...rule, scope: "item" })).toEqual({
        scope: "item",
      });
    }
  });
  it("rejects history that has no thread, allows a selected destination, and invalidates approvals", () => {
    expect(scopeProblem("tasks", { scope: "thread" })).toMatch(/thread/i);
    expect(scopeProblem("tasks", { scope: "thread" }, true)).toBeUndefined();
    expect(
      scopeProblem("notes", { scope: "tab", historyLimit: 1 }),
    ).toBeUndefined();
    const rule = {
      ...commandDefaults[2],
      actions: [{ kind: "agents.send" as const, approved: true }],
    };
    expect(updateEditorRule(rule, { scope: "item" }).actions[0].approved).toBe(
      false,
    );
  });
  it("retains scope and linked tabs if an empty main prompt uses the action's instructions", () => {
    const saved = prepareRuleSave({
      ...commandDefaults[0],
      prompt: "",
      scope: "thread",
      historyLimit: 4,
      context: ["notes" as const],
    });
    expect(saved.actions[0].transform).toMatchObject({
      scope: "thread",
      historyLimit: 4,
      context: ["notes"],
    });
  });
});

it("does not treat a record destination as permission to read a conversation", () => {
  const target = "record-id";
  expect(stepConversation({ kind: "contacts.save", target })).toBeUndefined();
  expect(stepConversation({ kind: "notes.append", target })).toBeUndefined();
  expect(
    stepConversation({ kind: "contacts.save", fromPrompt: true, target }),
  ).toBe(target);
  expect(stepConversation({ kind: "messages.text", target })).toBe(target);
});

it.each([
  "messages",
  "mail",
] as const)("shows the default matching context before the first %s save", (domain) => {
  const draft = defaultEditorRule(domain, "mailbox");
  expect(promptScope(domain, draft)).toEqual({
    scope: domain === "mail" ? "emails" : "lines",
    historyLimit: 8,
  });
  expect(promptScope(domain, { ...draft, promptSteps: ["write"] })).toEqual({
    scope: "item",
  });
  expect(promptScope(domain, { ...draft, scope: "item" })).toEqual({
    scope: "item",
  });
});
