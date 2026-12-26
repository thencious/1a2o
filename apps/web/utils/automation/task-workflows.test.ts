import { describe, expect, it } from "vitest";
import {
  defaultTaskWorkflows,
  taskDefaultPairs,
  orderInitialTaskWorkflows,
} from "./task-workflows";
import { timerGraphProblem, timersIn } from "./timers";
import { matchesEvent, type Workflow } from "./workspace";

describe("task rule order", () => {
  it("shows the conflict check after the calendar rules and keeps timers next to their listeners", () => {
    const defaults = defaultTaskWorkflows();
    expect(
      defaults
        .filter((r) => r.trigger !== "tasks.analysis")
        .map((r) => r.trigger),
    ).toEqual([
      "tasks.confirmed",
      "tasks.review",
      "tasks.calendar",
      "tasks.conflict",
      "tasks.scheduled",
      "tasks.timer",
      "tasks.scheduled",
      "tasks.timer",
      "tasks.scheduled",
      "tasks.timer",
    ]);
    for (const [i, rule] of defaults.entries()) {
      if (rule.timerId)
        expect(defaults[i - 1]?.actions[0].timer?.id).toBe(rule.timerId);
    }
  });

  it("upgrades the former layout without changing priority within any trigger or losing edits", () => {
    const rules = defaultTaskWorkflows();
    const by = (trigger: Workflow["trigger"]) =>
      rules.filter((r) => r.trigger === trigger);
    const old = [
      ...by("tasks.analysis").reverse(),
      ...by("tasks.conflict"),
      ...by("tasks.review"),
      ...by("tasks.confirmed"),
      ...by("tasks.calendar").reverse(),
      ...rules.filter(
        (r) => r.trigger === "tasks.scheduled" || r.trigger === "tasks.timer",
      ),
    ];
    const conflict = old.find((r) => r.trigger === "tasks.conflict")!;
    Object.assign(conflict, {
      id: "different-id",
      name: "Check for a collision",
      enabled: false,
    });
    const original = structuredClone(old);
    const migrated = orderInitialTaskWorkflows(old);
    expect(migrated.indexOf(conflict)).toBeGreaterThan(
      migrated.findLastIndex((r) => r.trigger === "tasks.calendar"),
    );
    expect(migrated).toHaveLength(old.length);
    for (const trigger of new Set(old.map((r) => r.trigger))) {
      expect(migrated.filter((r) => r.trigger === trigger)).toEqual(
        original.filter((r) => r.trigger === trigger),
      );
    }
    expect(timersIn(migrated)).toEqual(timersIn(original));
    expect(timerGraphProblem(migrated)).toBeFalsy();
    expect(orderInitialTaskWorkflows(migrated)).toBe(migrated);
  });

  it("leaves a custom layout intact", () => {
    const custom = defaultTaskWorkflows().reverse();
    expect(orderInitialTaskWorkflows(custom)).toBe(custom);
  });
});

it("dispatches one calendar action for timed or all-day tasks and none without timing", () => {
  const rules = defaultTaskWorkflows();
  const calendar = rules.filter((r) =>
    r.actions.some((a) => a.kind === "tasks.calendar"),
  );
  expect(calendar).toHaveLength(1);
  const rule = calendar[0];
  const event = { id: "task", title: "Bring a sample", text: "" };
  for (const timing of ["Timed", "All day"] as const) {
    const item = { ...event, timing };
    expect(matchesEvent(rule, "tasks.calendar", item)).toBe(true);
    expect(matchesEvent(rule, "tasks.confirmed", item)).toBe(false);
  }
  expect(matchesEvent(rule, "tasks.calendar", event)).toBe(false);
  expect(rule.actions).toEqual([{ kind: "tasks.calendar" }]);
});

it("offers only the missing half when restoring a split default, and no duplicate after migration", () => {
  for (const { before, after } of taskDefaultPairs()) {
    const missingFor = (saved: Workflow[]) =>
      defaultTaskWorkflows(saved).filter(
        (rule) =>
          before.some((r) => r.id === rule.id) &&
          !saved.some((r) => r.id === rule.id),
      );
    const [first, second] = before;
    expect(missingFor([])).toEqual([after]);
    expect(missingFor([first])).toEqual([second]);
    expect(
      missingFor([{ ...second, enabled: false, name: "My own setting" }]),
    ).toEqual([first]);
    expect(missingFor([first, second])).toEqual([]);
    expect(missingFor([after])).toEqual([]);
  }
});
