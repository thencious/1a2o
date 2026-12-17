import { describe, it, expect } from "vitest";
import { defaultTaskRules, taskPolicy } from "@/utils/todo/task-rules";
import { commandDefaults, newAction, workflowSchema } from "./workspace";
import { defaultRules } from "./local-rules";
import {
  asClassifier,
  asPolicy,
  changeRuleActions,
  defaultEditorRule,
  localValue,
  nativeSlots,
  restorePolicy,
  promptSummary,
  switchTrigger,
  updateEditorRule,
  taskValue,
  workflowValue,
  usesActionPrompt,
} from "./rule-editor";
import { matchingMessageCommands } from "@/utils/messages/commands";

describe("one rule editor", () => {
  it("preserves task policy values, classifier order, disabled states and cross-tab steps", () => {
    const tasks = defaultTaskRules();
    const original = taskPolicy(tasks);
    expect(taskPolicy(tasks.map(asPolicy).map(taskValue))).toEqual(original);
    const messages = defaultRules("messages");
    messages[1].enabled = false;
    messages[0].steps = [newAction("notes.create")];
    expect(
      messages.map((r) => asClassifier("messages", r)).map(localValue),
    ).toEqual(messages);
  });
  it("retains each task policy's actual action and parameters through an alternate trigger", () => {
    for (const [position, policy] of defaultTaskRules().entries()) {
      const edited = asPolicy(policy, position);
      const command = workflowSchema.parse(
        workflowValue({
          ...switchTrigger(edited, "tasks.hotkey"),
          command: "Ctrl+Alt+Q",
        }),
      );
      expect(command.actions[0].kind).toBe(`tasks.${policy.action}`);
      expect(command.prompt).toBeUndefined();
      expect(taskValue(restorePolicy(command))).toEqual(policy);
    }
  });
  it("preserves slots when several classifiers leave the list, including a disabled rule with additional steps", () => {
    const original = defaultRules("messages");
    original[1].enabled = false;
    original[1].steps = [newAction("tasks.create")];
    const moved = [1, 0].map((position) =>
      workflowSchema.parse(
        workflowValue({
          ...switchTrigger(
            asClassifier("messages", original[position], position),
            "messages.command",
          ),
          command: `assign-${position}`,
        }),
      ),
    );
    expect(nativeSlots(moved, 2)).toEqual([2, 3]);
    expect(nativeSlots(moved.slice(1), 3)).toEqual([1, 2, 3]);
    for (const rule of moved) {
      const restored = switchTrigger(rule, "messages.received");
      expect(localValue(restored)).toEqual(original[rule.nativeIndex!]);
    }
  });
  it("uses independent filtered calendar rules without losing the label and returns to classification after the last filter", () => {
    const original = {
      ...defaultRules("messages")[0],
      steps: [newAction("tasks.create")],
    };
    const rule = asClassifier("calendars", original, 2);
    const filtered = updateEditorRule(rule, {
      filters: [{ field: "title", operator: "contains", value: "Planning" }],
    });
    const stored = workflowSchema.parse(workflowValue(filtered));
    expect(stored.actions.map((a) => a.kind)).toEqual([
      "calendars.label",
      "tasks.create",
    ]);
    expect(localValue(updateEditorRule(stored, { filters: [] }))).toEqual(
      original,
    );
    const timed = switchTrigger(rule, "calendars.starts");
    const target = switchTrigger(
      { ...timed, actions: [{ ...timed.actions[0], target: "another-event" }] },
      "calendars.created",
    );
    expect(target.classifier).toBeUndefined();
    expect(target.actions[0].target).toBe("another-event");
  });
  it("moves the prompt to a command's native handler when the user chooses an action last", () => {
    const rule = {
      ...switchTrigger(defaultEditorRule("messages"), "messages.command"),
      name: "Send summary",
      command: "!recap",
      prompt: "Write a one-sentence answer",
    };
    const changed = updateEditorRule(
      rule,
      changeRuleActions(rule, [newAction("messages.reply")], false),
    );
    const stored = workflowSchema.parse(workflowValue(changed));
    expect(usesActionPrompt(stored)).toBe(true);
    expect(stored.prompt).toBeUndefined();
    expect(stored.actions[0].text).toBe(rule.prompt);
    expect(promptSummary(stored)).toBe(rule.prompt);
  });
  it("keeps personalized instructions when reassigning a command to a shortcut and back", () => {
    const reply = {
      ...commandDefaults[2],
      actions: [
        { ...commandDefaults[2].actions[0], text: "In Spanish", limit: 5 },
      ],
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
    expect(typed.prompt).toBeUndefined();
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
