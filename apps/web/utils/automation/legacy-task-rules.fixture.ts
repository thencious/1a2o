import {
  defaultTaskPreferences,
  separateDateInstructions,
  type TaskRule,
} from "@/utils/todo/task-rules";

// Previous versions stored executable actions alongside analysis preferences.
export function legacyTaskRules(): TaskRule[] {
  return [
    ...defaultTaskPreferences().flatMap((rule) =>
      rule.id === "date-language" ? separateDateInstructions() : [rule],
    ),
    ...(
      ["analyze", "timed", "all_day", "duplicates", "urgent", "remind"] as const
    ).map((action) => ({
      id: action === "all_day" ? "all-day" : action,
      action,
      enabled: true,
      name: action,
      condition: "",
      value: action === "urgent" ? 12 : 0,
    })),
  ];
}
