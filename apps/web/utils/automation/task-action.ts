import "server-only";
import { TZDate } from "@date-fns/tz";
import { analyzeTask } from "@/public/open-todo-zero/task-analysis.mjs";
import { hash } from "@/public/open-todo-zero/deadlines.js";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";
import { requestTodoAnalysis } from "@/utils/todo/ai";
import { syncTodoCalendar } from "@/utils/todo/calendar-service";
import { getTodoIntegration } from "@/utils/todo/integration-store";
import { getTodoState, saveTodoState } from "@/utils/todo/storage";
import {
  type TaskRule,
  taskPolicy,
  taskActionNames,
} from "@/utils/todo/task-rules";
import type { Invocation } from "./execute";
import type { Run } from "./workspace-store";

type Task = Awaited<ReturnType<typeof getTodoState>>["tasks"][number];
type Policy = TaskRule["action"];
type Outcome = Pick<Run, "status" | "detail">;

export async function applyTaskAction(
  userId: string,
  { action, item, source, manual }: Invocation,
  kind: Policy,
  logger: Logger,
): Promise<Outcome> {
  const id = action.target || (source === "tasks" ? item.itemId : undefined);
  if (!id) throw new SafeError("Open a task first.");
  const state = await getTodoState(userId);
  const task = state.tasks.find((t) => t.id === id);
  if (!task) throw new SafeError("The selected task no longer exists.");
  if (task.completedAt)
    return { status: "skipped", detail: "Task already completed" };
  const overrides = { ...task.rulePolicy };
  const before = JSON.stringify(overrides);
  switch (kind) {
    case "analyze":
      overrides.autoAnalyze = true;
      break;
    case "estimate":
      overrides.estimateWork = true;
      break;
    case "tomorrow":
      overrides.lateNightHour = action.value;
      break;
    case "instruction":
      overrides.instruction = action.text?.trim();
      break;
    case "manual":
      overrides.manualOverrides = true;
      break;
    case "urgent":
      overrides.urgentHours = action.value ?? 12;
      break;
    case "remind":
      overrides.reminderLeadMinutes = action.value ?? 0;
      break;
    case "timed":
      overrides.calendarTimed = true;
      break;
    case "all_day":
      overrides.calendarAllDay = true;
      break;
    case "duplicates":
      break;
  }
  const changed = before !== JSON.stringify(overrides);
  const updates: Partial<Task> = changed ? { rulePolicy: overrides } : {};
  if (
    kind === "analyze" ||
    kind === "estimate" ||
    kind === "instruction" ||
    kind === "tomorrow"
  ) {
    const text = `${task.title}\n${task.notes}`;
    const fingerprint = hash(text);
    const pending =
      task.aiState === "pending" &&
      task.aiInput === text &&
      Number(task.aiRequestedAt) > Date.now() - 270_000;
    const analyzed =
      task.aiState === "success" && task.analysisHash === fingerprint;
    if (!pending && (manual || !analyzed || (changed && kind !== "analyze"))) {
      const settings = await getTodoIntegration(userId);
      const policy = taskPolicy(settings.taskRules, overrides);
      if (kind === "estimate" && action.text?.trim())
        policy.aiInstructions = [action.text.trim(), policy.aiInstructions]
          .filter(Boolean)
          .join("\n\n");
      const result = await analyzeTask(
        text,
        Number(task.confirmedAt) || task.createdAt,
        {
          estimateWork: policy.estimateWork,
          zone: settings.timezone,
          dateAt: (...args: number[]) => zonedDate(settings.timezone, args),
          complete: async (body: Record<string, unknown>) => {
            const response = await requestTodoAnalysis(
              userId,
              body,
              "tasks",
              policy,
            );
            return new Response(JSON.stringify(response.body), {
              status: response.status,
            });
          },
        },
      );
      updates.estimatedSeconds = result.estimatedSeconds;
      // Estimating work must leave pending deadline analysis and evidence intact.
      if (kind !== "estimate") {
        Object.assign(updates, {
          aiInput: text,
          analysisHash: fingerprint,
          aiEvidence: result.evidence,
          aiState: "success",
          aiError: null,
        });
      }
      if (!task.deadlineOverride && kind !== "estimate") {
        const previous = task.deadline as { key?: string } | undefined;
        const next = result.deadline;
        if (next?.kind !== "relative" || next.key !== previous?.key)
          updates.deadline = next;
        if (next?.key !== previous?.key) updates.alerted = null;
      }
    }
  }
  if (Object.keys(updates).length) {
    // A model request may outlive an edit in Tasks. Never write an old task
    // list over it, even if only another task was edited during the call.
    const latest = await getTodoState(userId);
    const current = latest.tasks.find((t) => t.id === id);
    if (!current || JSON.stringify(current) !== JSON.stringify(task))
      throw new SafeError(
        "The task changed while this rule ran. Your edits were kept.",
      );
    Object.assign(current, updates, { updatedAt: Date.now() });
    await saveTodoState(userId, latest.revision, latest.tasks);
  }
  if (kind === "timed" || kind === "all_day" || kind === "duplicates") {
    const result = await syncTodoCalendar(
      userId,
      id,
      logger,
      undefined,
      undefined,
      kind,
    );
    if (result.kind === "duplicate")
      return { status: "done", detail: "Review possible duplicates in Tasks" };
    if (result.kind === "needs-calendar")
      return { status: "skipped", detail: "Choose a calendar in Tasks" };
    if (result.kind === "disabled")
      return {
        status: "skipped",
        detail:
          result.reason === "off"
            ? "Calendar sync is off"
            : "No matching task deadline",
      };
    if (result.kind === "unchanged")
      return {
        status: "done",
        detail:
          kind === "duplicates"
            ? "No duplicate needs review"
            : "Calendar already up to date",
      };
    if (result.kind === "skipped")
      return { status: "skipped", detail: "Calendar change skipped" };
  }
  return { status: "done", detail: `${taskActionNames[kind]} · ${task.title}` };
}

function zonedDate(timezone: string, parts: number[]) {
  if (parts.length === 1) return new TZDate(parts[0], timezone);
  const [year, month, day, hour = 0, minute = 0, second = 0] = parts;
  return new TZDate(year, month, day, hour, minute, second, timezone);
}
