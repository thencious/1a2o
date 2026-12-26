import { taskTiming } from "./calendar-matching";
import type { getTodoState } from "./storage";
import type { taskSignals } from "./task-signals";

type Tasks = Awaited<ReturnType<typeof getTodoState>>["tasks"];
type Signals = Awaited<ReturnType<typeof taskSignals>>;
const ranks = { Urgent: 0, Important: 1, Unimportant: 2, Completed: 3 };

export function tasksByPriority(tasks: Tasks, signals: Signals) {
  // taskSignals already checks the saved deadline, estimate and active rules.
  const urgent = new Set(
    signals.filter((s) => s.kind === "urgent").map((s) => s.taskId),
  );
  return tasks
    .map((task) => {
      const at = (task.deadline as { at?: unknown } | undefined)?.at;
      const priority: keyof typeof ranks = task.completedAt
        ? "Completed"
        : task.priority === "urgent" || urgent.has(task.id)
          ? "Urgent"
          : task.priority === "unimportant"
            ? "Unimportant"
            : "Important";
      return {
        id: task.id,
        title: task.title,
        createdAt: task.createdAt,
        completedAt: task.completedAt ?? null,
        priority,
        due:
          typeof at === "number" && Number.isFinite(new Date(at).getTime())
            ? at
            : null,
        allDay: typeof at === "number" && taskTiming(task) === "All day",
        order: Number(task.order) || 0,
      };
    })
    .sort(
      (a, b) =>
        ranks[a.priority] - ranks[b.priority] ||
        (b.completedAt ?? 0) - (a.completedAt ?? 0) ||
        (a.due ?? Number.POSITIVE_INFINITY) -
          (b.due ?? Number.POSITIVE_INFINITY) ||
        a.order - b.order ||
        b.createdAt - a.createdAt,
    );
}

export type TaskSummary = ReturnType<typeof tasksByPriority>[number];

// Match the checklist's ordering when moving between open and completed.
export function setTaskCompletion(
  tasks: Tasks,
  id: string,
  done: boolean,
  now: number,
) {
  const destination = tasks.filter(
    (t) => !!t.completedAt === done && t.id !== id,
  );
  const completedAt = done
    ? Math.max(now, ...destination.map((t) => (t.completedAt ?? 0) + 1))
    : null;
  const order =
    Math.min(0, ...destination.map((t) => Number(t.order) || 0)) - 1;
  return tasks.map((t) =>
    t.id === id && !!t.completedAt !== done ? { ...t, completedAt, order } : t,
  );
}
