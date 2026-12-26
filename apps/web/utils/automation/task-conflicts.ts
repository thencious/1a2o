import "server-only";
import type { RuleCheck } from "./rule-execution";
import type { Logger } from "@/utils/logger";
import { syncTodoCalendar } from "@/utils/todo/calendar-service";
import type { CalendarTarget } from "@/utils/todo/integration-store";
import type { TodoCalendarResult } from "@/utils/todo/calendar-types";
import { getTodoState } from "@/utils/todo/storage";
import { getWorkflows, hashId } from "./workspace-store";
import { taskContext } from "./task-context";
import { dispatchImmediate } from "./immediate";

export type CalendarChoice = NonNullable<
  Parameters<typeof syncTodoCalendar>[3]
>;

// Scanning for collisions is part of a safe calendar write. What happens to
// the collision is an event, dispatched after the calendar lock is released.
export async function syncFromTaskRule(
  userId: string,
  taskId: string,
  logger: Logger,
  mode?: "timed" | "all_day",
  target?: CalendarTarget,
  dispatch?: {
    beforeWrite: RuleCheck;
    occurrence: string;
    check?: RuleCheck;
    choice?: CalendarChoice;
  },
): Promise<TodoCalendarResult> {
  const result = await syncTodoCalendar(
    userId,
    taskId,
    logger,
    dispatch?.choice,
    target,
    mode,
    true,
    ...(dispatch ? [dispatch.beforeWrite] : []),
  );
  if (result.kind !== "duplicate") return result;
  await dispatch?.check?.();
  const config = await getWorkflows(userId, "tasks");
  const state = await getTodoState(userId);
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task || task.completedAt) return { kind: "skipped", taskId };
  const { prompt } = result;
  const item = {
    ...taskContext(task, state.revision),
    id: hashId(
      taskId,
      "conflict",
      dispatch?.occurrence ?? prompt.proposal.hash,
    ),
    text: [
      ...prompt.otherTasks,
      ...prompt.candidates.map((c) => c.event.title),
    ].join("\n"),
  };
  const event = { prompt, review: false };
  await dispatchImmediate(
    userId,
    config,
    { trigger: "tasks.conflict", item },
    logger,
    () => ({
      conflict: event,
      background: { parentCheck: dispatch?.check },
    }),
    { hasResult: () => event.review },
  );
  return event.review ? result : { kind: "skipped", taskId };
}
