import {
  isTaskPreference,
  defaultTaskPreferences,
  separateDateInstructions,
  taskDateInstruction,
  type TaskRule,
} from "@/utils/todo/task-rules";
import { taskPolicyKey } from "./action-catalog";
import { taskPrompt, type Workflow } from "./workspace";
import { timerPair } from "./timers";

type Details = Pick<Workflow, "id" | "name" | "enabled">;

export function confirmedTaskRule({ id, name, enabled }: Details): Workflow {
  return {
    id,
    name,
    enabled,
    trigger: "tasks.confirmed",
    promptSteps: ["write"],
    format: "task",
    prompt: taskPrompt,
    filters: [],
    actions: [{ kind: "tasks.analyze" }],
  };
}

export function taskCalendarRule(
  { id, name, enabled }: Details,
  timing?: "Timed" | "All day",
): Workflow {
  const group = (
    value: "Timed" | "All day",
  ): Pick<Workflow, "trigger" | "filters"> => ({
    trigger: "tasks.calendar",
    filters: [{ field: "timing", operator: "equals", value }],
  });
  return {
    id,
    name,
    enabled,
    ...group(timing ?? "Timed"),
    ...(!timing && { orTriggers: [group("All day")] }),
    actions: [{ kind: "tasks.calendar" }],
  };
}

export function defaultCalendarSync(): Workflow {
  return taskCalendarRule({
    id: "timed",
    name: "Sync timed and all-day tasks to calendar",
    enabled: true,
  });
}

// New workspaces start with ordinary, independent workflows. Names and IDs
// here are display defaults only. The dispatcher never checks them.
export function baseTaskWorkflows(): Workflow[] {
  return [
    confirmedTaskRule({
      id: "analyze",
      name: "Analyze confirmed tasks",
      enabled: true,
    }),
    defaultCalendarSync(),
    ...timerPair(
      {
        id: "urgent",
        name: "Automatic urgency",
        enabled: true,
        trigger: "tasks.scheduled",
        filters: [],
        actions: [{ kind: "tasks.urgent", runLate: true }],
      },
      { anchor: "start", offset: -720, estimate: true },
      undefined,
      "Urgency",
    ),
    ...timerPair(
      {
        id: "remind",
        name: "Start-work deadline alerts",
        enabled: true,
        trigger: "tasks.scheduled",
        filters: [],
        actions: [{ kind: "tasks.remind" }],
      },
      { anchor: "start", offset: 0, estimate: true },
      undefined,
      "Start work",
    ),
  ];
}

export function analysisInstruction(rule: TaskRule): Workflow {
  const { id, name, enabled, action, condition, value } = rule;
  return {
    id,
    name,
    enabled,
    trigger: "tasks.analysis",
    filters: [],
    actions: [
      {
        kind: `tasks.${action}`,
        ...(action !== "manual" && condition && { text: condition }),
        ...(action === "tomorrow" && { value }),
      },
    ],
  };
}
export function duplicateReview(
  rule: Details = {
    id: "duplicates",
    name: "Review existing tasks and events",
    enabled: true,
  },
): Workflow {
  return {
    id: rule.id,
    name: rule.name,
    enabled: rule.enabled,
    trigger: "tasks.conflict",
    filters: [],
    actions: [{ kind: "tasks.duplicates" }],
  };
}
export function manualUpdate(): Workflow {
  return {
    ...confirmedTaskRule({
      id: "update-task",
      name: "Update task from notes",
      enabled: true,
    }),
    trigger: "tasks.review",
    actions: [{ kind: "tasks.analyze", replaceManual: true }],
  };
}
export function overdueWorkflows(): Workflow[] {
  const [set, listener] = timerPair(
    {
      id: "overdue",
      name: "Group overdue tasks as urgent",
      enabled: true,
      trigger: "tasks.scheduled",
      filters: [],
      actions: [{ kind: "tasks.urgent", runLate: true }],
    },
    { anchor: "start", offset: 0 },
    undefined,
    "Deadline",
  );
  return [{ ...set, includePast: true }, listener];
}

// A customized or incomplete pair can still be restored one part at a time.
export function taskDefaultPairs() {
  return [
    {
      before: separateDateInstructions().map(analysisInstruction),
      after: analysisInstruction(taskDateInstruction()),
    },
    {
      before: [
        taskCalendarRule(
          { id: "timed", name: "Timed tasks to calendar", enabled: true },
          "Timed",
        ),
        taskCalendarRule(
          { id: "all-day", name: "Date-only tasks to calendar", enabled: true },
          "All day",
        ),
      ],
      after: defaultCalendarSync(),
    },
  ];
}

export function defaultTaskWorkflows(saved?: Workflow[]): Workflow[] {
  const defaults = completeTaskWorkflows(
    baseTaskWorkflows(),
    defaultTaskPreferences(),
  );
  if (!saved?.length) return defaults;
  const restored = new Map<string, Workflow[]>();
  for (const { before, after } of taskDefaultPairs()) {
    const [first, second] = before;
    const primary = saved.find((rule) => rule.id === first.id);
    const split =
      saved.some((rule) => rule.id === second.id) ||
      (primary &&
        primary.trigger === first.trigger &&
        !primary.orTriggers?.length &&
        primary.actions[0]?.text === first.actions[0].text);
    if (split) restored.set(after.id, before);
  }
  return defaults.flatMap((rule) => restored.get(rule.id) ?? [rule]);
}

export function completeTaskWorkflows(
  previous: Workflow[],
  preferences: TaskRule[],
  timingGuide = "",
): Workflow[] {
  const ids = new Set(previous.map((r) => r.id));
  const extras = preferences.filter(isTaskPreference).map((rule) => {
    if (
      rule.action !== "tomorrow" ||
      !timingGuide ||
      rule.condition.includes("{{LATE_NIGHT_CUTOFF}}")
    )
      return analysisInstruction(rule);
    return analysisInstruction({
      ...rule,
      condition: [rule.condition, timingGuide]
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 8000),
    });
  });
  const reviews = preferences.filter((r) => r.action === "duplicates");
  if (
    !previous.some(
      (rule) =>
        rule.trigger === "tasks.conflict" &&
        rule.actions.some((action) => action.kind === "tasks.duplicates"),
    )
  )
    extras.push(
      ...(reviews.length ? reviews.map(duplicateReview) : [duplicateReview()]),
    );
  extras.push(manualUpdate());
  const pair = overdueWorkflows();
  const timers = previous.flatMap((r) =>
    r.actions.flatMap((a) => (a.timer ? [a.timer] : [])),
  );
  const setter = pair[0].actions[0].timer!;
  while (timers.some((t) => t.name.toLowerCase() === setter.name.toLowerCase()))
    setter.name += " (tasks)";
  while (
    ids.has(pair[0].id) ||
    ids.has(pair[1].id) ||
    timers.some((t) => t.id === setter.id)
  ) {
    setter.id = pair[0].id = pair[1].timerId = crypto.randomUUID();
    pair[1].id = crypto.randomUUID();
  }
  const inserted = extras.map((r) => {
    if (ids.has(r.id)) r.id = crypto.randomUUID();
    ids.add(r.id);
    return r;
  });
  return orderInitialTaskWorkflows([...inserted, ...previous, ...pair]);
}

// The original list prepended the review steps to the rules they depend on.
// Only migrate that layout. Different triggers cannot compete, and within a
// trigger we preserve every rule's priority, including user-written prompts.
export function orderInitialTaskWorkflows(rules: Workflow[]): Workflow[] {
  const conflict = rules.findIndex((rule) => rule.trigger !== "tasks.analysis");
  if (conflict < 0 || rules[conflict].trigger !== "tasks.conflict")
    return rules;
  let review = conflict + 1;
  while (rules[review]?.trigger === "tasks.conflict") review++;
  const confirmed = review + 1;
  const calendar = confirmed + 1;
  if (
    rules[review]?.trigger !== "tasks.review" ||
    rules[confirmed]?.trigger !== "tasks.confirmed" ||
    rules[calendar]?.trigger !== "tasks.calendar"
  )
    return rules;
  let end = calendar + 1;
  while (rules[end]?.trigger === "tasks.calendar") end++;
  return [
    ...rules.slice(0, conflict),
    rules[confirmed],
    rules[review],
    ...rules.slice(calendar, end),
    ...rules.slice(conflict, review),
    ...rules.slice(end),
  ];
}

// A compatibility projection for clients that can read or edit only the
// original four analysis options. Conditional workflows stay in the editor.
export function analysisOption(rule: Workflow): TaskRule | undefined {
  const [step] = rule.actions;
  if (
    rule.trigger !== "tasks.analysis" ||
    rule.orTriggers?.length ||
    rule.filters.length ||
    rule.prompt?.trim() ||
    rule.actions.length !== 1 ||
    step.transform ||
    step.target
  )
    return;
  const action = taskPolicyKey(step.kind);
  if (!action || !isTaskPreference({ action })) return;
  return {
    action,
    id: rule.id,
    enabled: rule.enabled,
    name: rule.name,
    condition: step.text ?? "",
    value: step.value ?? 0,
  };
}
