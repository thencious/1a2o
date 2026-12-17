import type { taskPolicy } from "./task-rules";

export function taskReminderTime(
  task: {
    completedAt?: number | null;
    deadline?: unknown;
    estimatedSeconds?: unknown;
    rulePolicy?: { reminderLeadMinutes?: number };
  },
  policy: Pick<
    ReturnType<typeof taskPolicy>,
    "remindersEnabled" | "reminderLeadMinutes"
  >,
) {
  const due = task.deadline as { at?: number } | undefined;
  const minutes =
    task.rulePolicy?.reminderLeadMinutes ?? policy.reminderLeadMinutes;
  if (
    (!policy.remindersEnabled &&
      task.rulePolicy?.reminderLeadMinutes === undefined) ||
    task.completedAt ||
    !Number.isFinite(due?.at)
  )
    return null;
  const lead = minutes > 0 ? minutes * 60 : Number(task.estimatedSeconds) || 0;
  return { at: due!.at! - lead * 1000, due: due!.at! };
}
