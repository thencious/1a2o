import "server-only";
import { signalTask } from "@/utils/todo/task-signals";

import type { analyzeTask } from "@/public/open-todo-zero/task-analysis.mjs";
import { hash } from "@/public/open-todo-zero/deadlines.js";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";

import { syncFromTaskRule } from "./task-conflicts";
import { analysisOption, scopedOptions } from "./task-options";
import {
  syncTodoCalendar,
  queueCalendarReview,
} from "@/utils/todo/calendar-service";

import { getTodoState, saveTodoState } from "@/utils/todo/storage";
import { type TaskRule, taskActionNames } from "@/utils/todo/task-rules";
import type { Invocation } from "./execute";
import type { TodoCalendarResult } from "@/utils/todo/calendar-types";
import type { Run } from "./workspace-store";

type Task = Awaited<ReturnType<typeof getTodoState>>["tasks"][number];
export type TaskEditorResults = {
  task: Task;
  allowAnalysis: boolean;
  manualOverrides?: boolean;
  estimateOnly?: boolean;
  analysis?: Awaited<ReturnType<typeof analyzeTask>>;
  calendar?: TodoCalendarResult;
};
type Policy = TaskRule["action"] | "calendar";
type Outcome = Pick<Run, "status" | "detail"> & {
  blocked?: boolean;
  option?: TaskRule;
  value?: TodoCalendarResult;
};

export async function applyTaskAction(
  userId: string,
  {
    action,
    item,
    source,
    ruleId,
    editor,
    options,
    name,
    conflict,
    calendarChoice,
    background,
  }: Invocation,
  kind: Policy,
  logger: Logger,
  beforeWrite: () => Promise<void>,
  check?: () => Promise<void>,
): Promise<Outcome> {
  if (options && kind !== "calendar") {
    return {
      status: "done",
      detail: taskActionNames[kind],
      option: analysisOption(ruleId!, name, kind, action, item),
    };
  }
  const id = action.target || (source === "tasks" ? item.itemId : undefined);
  if (!id) throw new SafeError("Open a task first.");
  const live = editor?.task.id === id ? editor : undefined;
  const task =
    live?.task ?? (await getTodoState(userId)).tasks.find((t) => t.id === id);
  if (!task) throw new SafeError("The selected task no longer exists.");
  if (task.completedAt)
    return { status: "skipped", detail: "Task already completed" };
  const overrides = scopedOptions(task.rulePolicy, action);
  const before = JSON.stringify(task.rulePolicy ?? {});
  switch (kind) {
    case "urgent":
    case "remind":
      if (
        source === "tasks" &&
        !action.target &&
        item.timerId &&
        item.start &&
        Number((task.deadline as { at?: number } | undefined)?.at) !==
          Date.parse(item.start)
      )
        return { status: "skipped", detail: "The task was rescheduled." };
      await beforeWrite();
      await signalTask(userId, task, kind, source, item, ruleId);
      break;
    case "timed":
    case "all_day":
    case "calendar":
    case "duplicates":
      break;
  }
  const changed = before !== JSON.stringify(overrides);
  const updates: Partial<Task> = changed ? { rulePolicy: overrides } : {};
  const withResult =
    action.transform?.format === "task" &&
    (kind === "estimate" || kind === "tomorrow" || kind === "instruction");
  if (kind === "analyze" || withResult) {
    if (item.prepared?.format !== "task")
      throw new SafeError(
        "The prompt must return task timing and a work estimate.",
      );
    const output = item.prepared.data;
    if (output.taskId === id && output.original !== JSON.stringify(task))
      throw new SafeError(
        "This task changed during analysis. Your edits were kept.",
      );
    const { result } = output;
    if (!result)
      return {
        status: "skipped",
        detail: "Task already analyzed or in progress",
      };
    const manualOverrides = output.manualOverrides && !action.replaceManual;
    if (live) {
      live.analysis = result;
      live.manualOverrides = manualOverrides;
      live.estimateOnly = kind === "estimate";
    } else {
      const text = `${task.title}\n${task.notes}`;
      if (kind !== "estimate")
        Object.assign(updates, {
          aiInput: text,
          analysisHash: hash(text),
          aiEvidence: result.evidence,
          aiState: "success",
          aiError: null,
        });
      if (
        result.estimatedSeconds != null &&
        !(manualOverrides && task.estimateEditedAt)
      ) {
        updates.estimatedSeconds = result.estimatedSeconds;
        updates.estimateEditedAt = undefined;
      }
      if (kind !== "estimate" && (!task.deadlineOverride || !manualOverrides)) {
        const previous = task.deadline as { key?: string } | undefined;
        const next = result.deadline;
        if (next?.kind !== "relative" || next.key !== previous?.key)
          updates.deadline = next;
        if (next?.key !== previous?.key) updates.alerted = null;
        updates.deadlineOverride = false;
      }
    }
  }
  if (Object.keys(updates).length && (!live || changed)) {
    // A model request may outlive an edit in Tasks. Never write an old task
    // list over it, even if only another task was edited during the call.
    const latest = await getTodoState(userId);
    const current = latest.tasks.find((t) => t.id === id);
    if (!current || JSON.stringify(current) !== JSON.stringify(task))
      throw new SafeError(
        "The task changed while this automation ran. Your edits were kept.",
      );
    Object.assign(current, updates, { updatedAt: Date.now() });
    await beforeWrite();
    await saveTodoState(userId, latest.revision, latest.tasks);
  }
  if (
    kind === "calendar" ||
    kind === "timed" ||
    kind === "all_day" ||
    kind === "duplicates"
  ) {
    if (conflict && conflict.prompt.taskId === id) {
      if (kind !== "duplicates")
        return {
          status: "skipped",
          detail: "Calendar write blocked by a duplicate.",
        };
      await beforeWrite();
      await queueCalendarReview(userId, conflict.prompt);
      conflict.review = true;
      return { status: "done", detail: "Review possible duplicates in Tasks" };
    }
    const dispatch =
      background || check || calendarChoice
        ? { beforeWrite, check, occurrence: item.id, choice: calendarChoice }
        : undefined;
    const reviewHooks: [boolean?, (() => Promise<void>)?] = dispatch
      ? [false, beforeWrite]
      : [];
    const result =
      kind === "duplicates"
        ? await syncTodoCalendar(
            userId,
            id,
            logger,
            undefined,
            undefined,
            kind,
            ...reviewHooks,
          )
        : await syncFromTaskRule(
            userId,
            id,
            logger,
            kind === "calendar" ? undefined : kind,
            undefined,
            dispatch,
          );
    if (live) live.calendar = result;
    if (result.kind === "duplicate")
      return {
        status: "done",
        detail: "Review possible duplicates in Tasks",
        value: result,
      };
    if (result.kind === "needs-calendar")
      return {
        status: "skipped",
        detail: "Choose a calendar in Tasks",
        blocked: true,
      };
    if (result.kind === "disabled")
      return {
        status: "skipped",
        blocked: result.reason === "off",
        detail:
          result.reason === "off"
            ? "Calendar sync is off"
            : "No matching task deadline",
      };
    if (result.kind === "unchanged")
      return {
        status: "done",
        value: result,
        detail:
          kind === "duplicates"
            ? "No duplicate needs review"
            : "Calendar already up to date",
      };
    if (result.kind === "skipped")
      return { status: "skipped", detail: "Calendar change skipped" };
    return {
      status: "done",
      detail: `Calendar · ${task.title}`,
      value: result,
    };
  }
  return {
    status: "done",
    detail: `${taskActionNames[kind]} · ${task.title}`,
  };
}
