import type { getTodoState } from "@/utils/todo/storage";
import { taskTiming } from "@/utils/todo/calendar-matching";
import type { RuleEvent } from "./workspace";

type Task = Awaited<ReturnType<typeof getTodoState>>["tasks"][number];

// The editor, observer, shortcuts and notification planner need identical
// source fields so a filter has the same meaning at both ends of a timer.
export function taskContext(task: Task, revision?: string): RuleEvent {
  const due = Number((task.deadline as { at?: unknown } | undefined)?.at);
  return {
    id: task.id,
    itemId: task.id,
    revision,
    title: task.title,
    text: task.notes?.slice(0, 8000) ?? "",
    start:
      Number.isFinite(due) && due > 0 ? new Date(due).toISOString() : undefined,
    estimatedSeconds: Number(task.estimatedSeconds) || 0,
    completedAt: task.completedAt ?? undefined,
    timing: taskTiming(task),
  };
}
