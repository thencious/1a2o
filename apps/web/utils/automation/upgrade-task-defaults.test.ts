import { describe, expect, it } from "vitest";
import { separateDateInstructions, taskPolicy } from "@/utils/todo/task-rules";
import {
  analysisInstruction,
  analysisOption,
  taskCalendarRule,
} from "./task-workflows";
import { consolidateTaskDefaults } from "./upgrade-task-defaults";
import { matchesEvent, type Workflow } from "./workspace";

const tasks = () => separateDateInstructions().map(analysisInstruction);
const calendar = () => [
  taskCalendarRule(
    { id: "timed", name: "Timed tasks to calendar", enabled: true },
    "Timed",
  ),
  taskCalendarRule(
    { id: "all-day", name: "Date-only tasks to calendar", enabled: true },
    "All day",
  ),
];
const custom: Workflow = {
  id: "user-rule",
  name: "Save a note",
  trigger: "tasks.calendar",
  filters: [],
  enabled: true,
  actions: [{ kind: "notes.create", title: "Details" }],
};
const merged = (rules: Workflow[]) => consolidateTaskDefaults(rules, {});

it("preserves the exact instructions, including order and spacing, when joining date guidance", () => {
  const old = tasks();
  const result = merged(old)!;
  const policy = (rows: Workflow[]) =>
    taskPolicy(rows.flatMap((rule) => analysisOption(rule) ?? []));
  expect(result.rules).toHaveLength(1);
  expect(policy(result.rules)).toStrictEqual(policy(old));
  expect(merged(result.rules)).toBeUndefined();
});

it("keeps the old task calendar truth table, action order and activation times", () => {
  const before = [custom, ...calendar()];
  const after = consolidateTaskDefaults(before, {
    [custom.id]: 2,
    timed: 9,
    "all-day": 9,
  })!;
  expect(after.since).toEqual({ [custom.id]: 2, timed: 9 });
  expect(after.rules).toHaveLength(2);
  for (const trigger of [
    "tasks.calendar",
    "tasks.review",
    "tasks.scheduled",
    "tasks.completed",
  ] as const) {
    for (const timing of [
      "Timed",
      "All day",
      undefined,
      "",
      "Unknown",
      "timed",
      " ALL DAY ",
    ]) {
      const event = { id: "task", title: "Check record", text: "", timing };
      const execute = (rules: Workflow[]) =>
        rules
          .filter((rule) => matchesEvent(rule, trigger, event))
          .flatMap((rule) => rule.actions);
      expect(execute(after.rules), `${trigger} · ${timing}`).toStrictEqual(
        execute(before),
      );
    }
  }
  expect(merged(after.rules)).toBeUndefined();
});

describe.each([
  ["date guidance", tasks],
  ["calendar sync", calendar],
] as const)("%s overrides", (_label, pair) => {
  it("leaves deleted, reordered, separated and independently activated rules alone", () => {
    const [first, second] = pair();
    for (const rows of [
      [first],
      [second],
      [second, first],
      [first, custom, second],
    ]) {
      expect(merged(rows)).toBeUndefined();
    }
    expect(
      consolidateTaskDefaults([first, second], {
        [first.id]: 9,
        [second.id]: 15,
      }),
    ).toBeUndefined();
  });
  it("leaves either rule unchanged after an edit, rename, extra action, filter or toggle", () => {
    for (const i of [0, 1]) {
      const rule = pair()[i];
      for (const patch of [
        { id: "other" },
        { name: "Customized" },
        { enabled: false },
        { prompt: "Important" },
        { actions: [...rule.actions, ...custom.actions] },
        { filters: [{ field: "title", operator: "contains", value: "work" }] },
        { orTriggers: [{ trigger: "tasks.completed", filters: [] }] },
      ] satisfies Partial<Workflow>[]) {
        const prior = pair();
        prior[i] = { ...rule, ...patch };
        const saved = structuredClone(prior);
        expect(merged(prior)).toBeUndefined();
        expect(prior).toStrictEqual(saved);
      }
    }
  });
});

it("consolidates an unrelated untouched pair without changing an edited pair", () => {
  const dates = tasks();
  dates[0].actions[0].text = "Custom instruction";
  const before = [...dates, ...calendar()];
  const after = merged(before)!;
  expect(after.rules).toHaveLength(3);
  expect(after.rules.slice(0, 2)).toEqual(dates);
  expect(after.rules[2].orTriggers?.length).toBe(1);
  expect(before).toHaveLength(4);
});
