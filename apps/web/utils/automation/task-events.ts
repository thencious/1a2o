import "server-only";
import { dispatchImmediate } from "./immediate";
import type { Logger } from "@/utils/logger";
import { SafeError } from "@/utils/error";
import { getTodoState } from "@/utils/todo/storage";
import { getTodoIntegration } from "@/utils/todo/integration-store";
import { taskCalendarProposal } from "@/utils/todo/calendar-matching";
import type { TodoCalendarResult } from "@/utils/todo/calendar-types";
import { withFileLock } from "@/utils/storage/files.mjs";
import {
  getWorkflows,
  hashId,
  workspaceFile,
  observeVersion,
  unfinishedRunIds,
} from "./workspace-store";
import { eventWindow } from "./delivery-window";
import { taskContext } from "./task-context";
import type { TaskEditorResults } from "./task-action";

// Read the saved version, rather than accepting text or an arbitrary action
// from a frame. The editor remains responsible for merging in-flight edits.
async function dispatch(
  userId: string,
  taskId: string,
  logger: Logger,
  confirmedAt?: number,
  allowAnalysis = true,
  updateRequest?: string,
) {
  const [{ tasks, revision }, config] = await Promise.all([
    getTodoState(userId),
    getWorkflows(userId, "tasks"),
  ]);
  const task = tasks.find((t) => t.id === taskId);
  if (!task || task.completedAt || !config.enabled) return;
  const editor: TaskEditorResults = {
    task,
    allowAnalysis,
  };
  const trigger = updateRequest
    ? "tasks.review"
    : confirmedAt !== undefined
      ? "tasks.confirmed"
      : "tasks.calendar";
  const proposal =
    confirmedAt === undefined
      ? taskCalendarProposal(task, (await getTodoIntegration(userId)).timezone)
      : null;
  if (
    confirmedAt !== undefined &&
    confirmedAt !== (task.confirmedAt || task.createdAt)
  )
    throw new SafeError(
      "The title changed before analysis. The new text is safe.",
    );
  if (confirmedAt === undefined && !proposal) return;
  const occurrence = hashId(
    taskId,
    trigger,
    updateRequest ?? confirmedAt ?? proposal?.hash,
  );
  const item = {
    ...taskContext(task, revision),
    id: proposal
      ? await observeVersion(userId, hashId(trigger, taskId), occurrence)
      : occurrence,
    time: updateRequest
      ? Date.now()
      : (confirmedAt ??
        (Number(task.updatedAt) || Number(task.confirmedAt) || task.createdAt)),
  };
  const selected = allowAnalysis
    ? config
    : {
        ...config,
        rules: config.rules.filter(
          (r) => !r.prompt?.trim() && !r.actions.some((a) => a.transform),
        ),
      };
  const now = Date.now();
  // An explicit recheck can finish a previously blocked future event.
  // Merely opening Tasks must not backfill unrelated old actions.
  const stale = item.time < now - eventWindow;
  if (stale && proposal && Date.parse(item.start ?? "") <= now) return;
  const pending = stale ? await unfinishedRunIds(userId) : undefined;
  await dispatchImmediate(
    userId,
    selected,
    { trigger, item },
    logger,
    () => ({ editor }),
    { pending, hasResult: () => !!(editor.analysis || editor.calendar) },
  );
  return editor;
}

export async function confirmTaskTitle(
  userId: string,
  taskId: string,
  confirmedAt: number,
  logger: Logger,
  allowAnalysis = true,
  updateRequest?: string,
) {
  const result = await withFileLock(
    workspaceFile(userId, `confirm-${hashId(taskId)}`),
    () =>
      dispatch(
        userId,
        taskId,
        logger,
        confirmedAt,
        allowAnalysis,
        updateRequest,
      ),
  );
  return {
    analysis: result?.analysis ?? null,
    ...(result?.analysis && { manualOverrides: result.manualOverrides }),
    estimateOnly: result?.estimateOnly ?? false,
  };
}

export async function taskReadyForCalendar(
  userId: string,
  taskId: string,
  logger: Logger,
): Promise<TodoCalendarResult> {
  const result = await withFileLock(
    workspaceFile(userId, `calendar-${hashId(taskId)}`),
    () => dispatch(userId, taskId, logger),
  );
  return result?.calendar ?? { kind: "skipped", taskId };
}
