import { describe, expect, it } from "vitest";
import { legacyTaskRules } from "./legacy-task-rules.fixture";
import { taskWorkflows, upgradeTiming, upgradeRule } from "./upgrade";
import { defaultTaskWorkflows } from "./task-workflows";
import { timerGraphProblem, timerAt, timerPlan, timerPair } from "./timers";
import { saveWorkflows, newAction } from "./workspace";
import {
  changeRuleActions,
  updateEditorRule,
  workflowValue,
} from "./rule-editor";

const due = Date.UTC(2026, 11, 22, 12);
const item = { start: new Date(due).toISOString(), estimatedSeconds: 1800 };
const hour = 3_600_000;

describe("Named timers", () => {
  it.each([
    ["tasks.due", "tasks.scheduled", "start", -45],
    ["calendars.starts", "calendars.scheduled", "start", -45],
    ["calendars.ends", "calendars.scheduled", "end", 45],
  ] as const)("upgrades %s once, preserving its offset, filters, prompt and steps", (trigger, scheduled, anchor, offset) => {
    const legacy = {
      id: "prepare",
      name: "Prepare",
      enabled: true,
      trigger,
      minutes: 45,
      filters: [{ field: "title", operator: "contains", value: "Budget" }],
      prompt: "Check that the review is still happening.",
      actions: [newAction("notes.create"), newAction("tasks.create")],
    };
    const [setter, listener] = upgradeTiming(upgradeRule(legacy));
    expect(setter.trigger).toBe(scheduled);
    expect(setter.actions[0].timer).toMatchObject({
      id: listener.timerId,
      anchor,
      offset,
      late: "skip",
    });
    expect(listener.trigger).toBe(`${trigger.split(".")[0]}.timer`);
    expect(listener).toMatchObject({
      filters: legacy.filters,
      prompt: legacy.prompt,
      actions: legacy.actions,
    });
    expect([setter, listener].flatMap(upgradeTiming)).toEqual([
      setter,
      listener,
    ]);
    expect(
      saveWorkflows.safeParse({
        domain: trigger.split(".")[0],
        revision: "initial",
        enabled: true,
        rules: [setter, listener],
      }).success,
    ).toBe(true);
  });
  it("preserves both legacy timings when the firing rule is edited", () => {
    const [setUrgent, urgent, setReminder, remind] =
      defaultTaskWorkflows().filter(
        (r) => r.timerId || r.actions.some((a) => a.timer),
      );
    expect(
      taskWorkflows(legacyTaskRules())
        .slice(3)
        .map((r) => r.actions),
    ).toEqual([setUrgent, urgent, setReminder, remind].map((r) => r.actions));
    expect(setUrgent.trigger).toBe("tasks.scheduled");
    expect(urgent.trigger).toBe("tasks.timer");
    expect(urgent.timerId).toBe(setUrgent.actions[0].timer?.id);
    expect(remind.timerId).toBe(setReminder.actions[0].timer?.id);
    expect(timerAt(setUrgent.actions[0].timer!, item, due)).toBe(
      due - 12.5 * hour,
    );
    expect(timerAt(setReminder.actions[0].timer!, item, due)).toBe(
      due - 0.5 * hour,
    );
    const changed = updateEditorRule(
      urgent,
      changeRuleActions(urgent, [newAction("notes.create")]),
    );
    expect(changed).toMatchObject({
      trigger: "tasks.timer",
      timerId: urgent.timerId,
      actions: [{ kind: "notes.create" }],
    });
    expect(
      saveWorkflows.parse({
        domain: "tasks",
        enabled: true,
        revision: "initial",
        rules: [setUrgent, workflowValue(changed), setReminder, remind],
      }).rules,
    ).toHaveLength(4);
  });
  it("preserves fixed reminders, disabled settings and fractional hours", () => {
    const old = legacyTaskRules().map((r) =>
      r.action === "remind"
        ? { ...r, value: 45, enabled: false }
        : { ...r, value: 0.25 },
    );
    const [a, , b, c] = taskWorkflows(old).slice(3);
    expect(timerAt(a.actions[0].timer!, item, due)).toBe(due - 0.75 * hour);
    expect(timerAt(b.actions[0].timer!, item, due)).toBe(due - 0.75 * hour);
    expect(c.enabled).toBe(false);
    expect(taskWorkflows([])).toEqual([]);
  });
  it("uses the configured late policy independently of the tab or follow-up action", () => {
    const schedule = { anchor: "start" as const, offset: -60 };
    const now = due - hour / 2;
    expect(timerPlan(schedule, item, now)).toEqual({ status: "set", at: now });
    expect(timerPlan({ ...schedule, late: "skip" }, item, now)).toEqual({
      status: "late",
    });
    expect(timerPlan({ ...schedule, late: "skip" }, item, due - hour)).toEqual({
      status: "set",
      at: due - hour,
    });
    expect(timerPlan(schedule, {}, now)).toEqual({ status: "missing" });
  });
  it("separates time anchors and rejects circular, orphaned or ambiguous dependencies", () => {
    const [source, listener] = timerPair(
      {
        id: "review",
        name: "Review",
        trigger: "calendars.scheduled",
        actions: [newAction("notes.create")],
        filters: [],
        enabled: true,
      },
      { anchor: "end", offset: 15 },
    );
    const spec = source.actions[0].timer!;
    expect(timerAt(spec, item, due)).toBeNull();
    expect(timerAt(spec, { ...item, end: item.start }, due)).toBe(
      due + hour / 4,
    );
    const valid = (rules: unknown[]) =>
      saveWorkflows.safeParse({
        domain: "calendars",
        enabled: true,
        revision: "initial",
        rules,
      }).success;
    expect(timerGraphProblem([listener])).toBeTruthy();
    expect(valid([source, listener, { ...listener, id: "copy" }])).toBe(true);
    expect(
      timerGraphProblem([source, listener, { ...source, id: "collision" }]),
    ).toBeTruthy();
    expect(
      timerGraphProblem([{ ...listener, actions: source.actions }]),
    ).toBeTruthy();
  });
});
