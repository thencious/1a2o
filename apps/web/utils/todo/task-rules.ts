import { z } from "zod";

export const taskRule = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  condition: z.string().max(8000),
  action: z.enum([
    "analyze",
    "estimate",
    "tomorrow",
    "instruction",
    "timed",
    "all_day",
    "duplicates",
    "urgent",
    "remind",
    "manual",
  ]),
  enabled: z.boolean(),
  value: z.number().min(0).max(10_080).default(0),
});
export function isTaskPreference(rule: Pick<TaskRule, "action">) {
  return (
    rule.action === "instruction" ||
    rule.action === "estimate" ||
    rule.action === "tomorrow" ||
    rule.action === "manual"
  );
}
export const taskRuleList = z
  .array(taskRule)
  .max(100)
  .superRefine((rules, ctx) => {
    if (new Set(rules.map((rule) => rule.id)).size !== rules.length)
      ctx.addIssue({
        code: "custom",
        message: "Automation IDs must be unique.",
      });
    if (rules.some((r) => !isTaskPreference(r)))
      ctx.addIssue({
        code: "custom",
        message:
          "Save automatic actions in Automation. These settings are for task analysis.",
      });
    if (
      rules.some(
        (rule) =>
          rule.action === "tomorrow" &&
          (!Number.isInteger(rule.value) || rule.value > 23),
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "The late-night cutoff must be a whole hour from 0 to 23.",
      });
  });
export type TaskRule = z.infer<typeof taskRule>;
export const taskActionNames: Record<TaskRule["action"], string> = {
  analyze: "Apply task details",
  estimate: "Use work estimates",
  tomorrow: "Late-night cutoff",
  instruction: "Add analysis instructions",
  timed: "Add timed event",
  all_day: "Add all-day event",
  duplicates: "Review duplicate tasks and events",
  urgent: "Mark urgent",
  remind: "Send task alert",
  manual: "Preserve manual timing",
};
export function separateDateInstructions(): TaskRule[] {
  return [
    {
      id: "date-language",
      name: "Calendar deadline language",
      condition:
        "Resolve relative phrases from the original task reference, in the sender timezone. Add compound relative durations. For calendar dates, before a weekday/date means 00:00 at its start; by/due means 23:59:59 at its end. By next week means next Monday 00:00. Weekdays and day-of-month mean the next occurrence, including today. A bare event without a clock time uses noon for its task deadline, but becomes an all-day calendar event. Date-only deadlines use end of day for the task and an all-day calendar event.",
      action: "instruction",
      enabled: true,
      value: 0,
    },
    {
      id: "explicit-times",
      name: "Honor explicit dates and times",
      condition:
        "Explicit dates and times take precedence over defaults. Respect morning, afternoon, evening and night; infer a plausible time within the stated part of day. A bare event tomorrow without a time uses noon for its task deadline. A by/due tomorrow deadline uses 23:59:59. These task defaults must not turn date-only calendar items into timed appointments.",
      action: "instruction",
      enabled: true,
      value: 0,
    },
  ];
}

export function taskDateInstruction(): TaskRule {
  const [relative, explicit] = separateDateInstructions();
  return {
    ...relative,
    name: "Interpret task dates and times",
    condition: [relative.condition, explicit.condition].join("\n\n"),
  };
}

export function defaultTaskPreferences(): TaskRule[] {
  return [
    {
      id: "estimate",
      name: "Estimate focused work",
      condition:
        "Use an explicit work-duration estimate when given; otherwise estimate focused work conservatively. Work duration is separate from time remaining until the deadline.",
      action: "estimate",
      enabled: true,
      value: 0,
    },
    {
      id: "tomorrow",
      name: "Late-night tomorrow",
      condition:
        "Before the cutoff hour, tomorrow/tmr/tmrw means the same calendar day as the task reference. From the cutoff onward it means the next day.",
      action: "tomorrow",
      enabled: true,
      value: 5,
    },
    taskDateInstruction(),
    {
      id: "manual",
      name: "Respect manual deadlines",
      condition:
        "A manually edited deadline is preserved during automatic title analysis. Clicking Update AI explicitly requests a fresh AI deadline.",
      action: "manual",
      enabled: true,
      value: 0,
    },
  ];
}
export const taskOverrides = z.object({
  instruction: z.string().trim().max(8000).optional(),
  lateNightHour: z.number().int().min(0).max(23).optional(),
  estimateWork: z.literal(true).optional(),
  manualOverrides: z.literal(true).optional(),
});

export function taskPolicy(
  configured: TaskRule[] = defaultTaskPreferences(),
  overrides: z.infer<typeof taskOverrides> = {},
) {
  let rules = configured;
  if (overrides.lateNightHour !== undefined) {
    rules = [
      {
        id: "task-cutoff",
        enabled: true,
        name: "Task cutoff",
        condition:
          rules.find((r) => r.enabled && r.action === "tomorrow")?.condition ??
          "",
        action: "tomorrow",
        value: overrides.lateNightHour,
      },
      ...rules.filter((rule) => rule.action !== "tomorrow"),
    ];
  }
  const first = (action: TaskRule["action"]) =>
    rules.find((rule) => rule.action === action && rule.enabled);
  const tomorrow = first("tomorrow");
  const instructions = rules
    .filter((rule) => rule.enabled)
    .flatMap((rule) =>
      rule.action === "instruction"
        ? [rule.condition]
        : rule.action === "tomorrow"
          ? [
              `Configured cutoff ${String(rule.value).padStart(2, "0")}:00 local time.`,
              rule.condition.replaceAll(
                "{{LATE_NIGHT_CUTOFF}}",
                `${String(rule.value).padStart(2, "0")}:00`,
              ),
            ]
          : rule.action === "estimate"
            ? [rule.condition]
            : [],
    );
  return {
    estimateWork: overrides.estimateWork ?? Boolean(first("estimate")),
    manualOverrides: overrides.manualOverrides ?? Boolean(first("manual")),
    lateNightHour: tomorrow?.value ?? 0,
    aiInstructions: [overrides.instruction, ...instructions]
      .filter(Boolean)
      .join("\n\n"),
  };
}
