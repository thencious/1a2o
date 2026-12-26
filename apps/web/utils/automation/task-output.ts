import "server-only";
import type { RuleCheck } from "./rule-execution";
import { TZDate } from "@date-fns/tz";
import { analyzeTask } from "@/public/open-todo-zero/task-analysis.mjs";
import type { Logger } from "@/utils/logger";
import { SafeError } from "@/utils/error";
import { requestTodoAnalysis } from "@/utils/todo/ai";
import { getTodoState } from "@/utils/todo/storage";
import { getTodoIntegration } from "@/utils/todo/integration-store";
import {
  taskActionNames,
  taskPolicy,
  type TaskRule,
} from "@/utils/todo/task-rules";
import { dispatchImmediate } from "./immediate";
import { getWorkflows, hashId } from "./workspace-store";
import { taskContext } from "./task-context";
import {
  scopedOptions,
  contributesToAnalysis,
  analysisOption,
} from "./task-options";
import { returnsText, taskPolicyKey } from "./action-catalog";
import { planEvents } from "./events";
import { previewItem } from "./preview";
import type { RuleAction, RuleEvent } from "./workspace";

export type TaskOutput = Awaited<ReturnType<typeof prepareTaskOutput>>;

// Build the instructions with regular workflows. The same task, original
// reference time and captured prompt feed every destination in this run.
export async function prepareTaskOutput(
  userId: string,
  source: RuleEvent,
  prompt: string,
  logger: Logger,
  taskId?: string,
  extra?: unknown,
  step?: RuleAction,
  parentCheck?: RuleCheck,
  mode?: "preview",
) {
  const [state, settings, config] = await Promise.all([
    taskId ? getTodoState(userId) : undefined,
    getTodoIntegration(userId),
    getWorkflows(userId, "tasks"),
  ]);
  const task = state?.tasks.find((t) => t.id === taskId);
  // A completion event can still supply timing to other destinations. Reject
  // a stale open-task event if the task was completed while it was pending.
  if (
    taskId &&
    (!task || (task.completedAt && task.completedAt !== source.completedAt))
  )
    throw new SafeError("This task changed or is no longer available.");
  const scoped = scopedOptions(task?.rulePolicy, step);
  const original = task ? JSON.stringify(task) : undefined;
  const base = task
    ? `${task.title}\n${task.notes}`
    : `${source.title}\n${source.text}`;
  // An action can be re-observed after the task write but before its
  // journal commit. Recognize that exact delivery on the destination. The
  // generic journal owns "skip unchanged" across distinct occurrences.
  const delivery =
    step && task && source.requestId
      ? hashId(
          "task-delivery",
          source.requestId,
          task.id,
          base,
          prompt,
          scoped,
          settings.timezone,
          source.argument,
          extra,
        )
      : undefined;
  const evidence = task?.aiEvidence;
  if (
    delivery &&
    task?.aiState === "success" &&
    evidence &&
    typeof evidence === "object" &&
    "ruleDelivery" in evidence &&
    evidence.ruleDelivery === delivery
  )
    return { result: null, manualOverrides: true, taskId, original };
  const item = task
    ? taskContext(task, state?.revision)
    : { title: source.title, text: source.text };
  const options: TaskRule[] = [];
  const time = Date.now();
  const event = {
    ...item,
    id: hashId("analysis", source.id, source.requestId, taskId, prompt),
  };
  // Retain every option until its consumer succeeds. A retry must never
  // repeat a committed write or lose an option that depends on earlier data.
  const sourceEvent = { trigger: "tasks.analysis" as const, item: event };
  let count = 0;
  if (mode) {
    // Only the in-memory instructions are inputs to this preview. Never
    // dispatch other actions on the analysis trigger or write a checkpoint.
    const plan = await planEvents(userId, config, [sourceEvent], time, true);
    const dependencies = new Map<unknown[], number>();
    for (const { action, pipeline } of plan)
      if (pipeline && contributesToAnalysis(action))
        dependencies.set(pipeline.values, pipeline.index);

    for (const step of plan) {
      const { action, pipeline } = step;
      if (
        !pipeline ||
        pipeline.index > (dependencies.get(pipeline.values) ?? -1)
      )
        continue;
      const option = contributesToAnalysis(action);
      if (!option && !returnsText(action.kind)) continue;
      const prepared = await previewItem(userId, step, logger);
      if (!option) continue;
      if (prepared === undefined)
        throw new SafeError(
          "This task instruction needs a live action result.",
        );
      if (!prepared) continue;
      const kind = taskPolicyKey(action.kind)!;
      options.push(
        analysisOption(step.ruleId!, step.name, kind, action, prepared),
      );
      pipeline.values[pipeline.index] = taskActionNames[kind];
    }
  } else
    count = await dispatchImmediate(
      userId,
      config,
      sourceEvent,
      logger,
      (step) => ({
        options: contributesToAnalysis(step.action) ? options : undefined,
        background: { retainUntil: event.id, parentCheck },
      }),
    );
  await parentCheck?.();
  const policy = taskPolicy(options, scoped);
  policy.aiInstructions = [
    prompt,
    step?.kind === "tasks.estimate" && step.text?.trim(),
    policy.aiInstructions,
  ]
    .filter(Boolean)
    .join("\n\n");
  const supplemental =
    extra || source.argument
      ? "\n\nReference data:\n" +
        JSON.stringify({ context: extra, guidance: source.argument })
      : "";
  const timezone = settings.timezone;
  const result = await analyzeTask(
    base + supplemental,
    Number(task?.confirmedAt) || task?.createdAt || time,
    {
      zone: timezone,
      configured: true,
      estimateWork: policy.estimateWork,
      dateAt: (...args: number[]) => zonedDate(timezone, args),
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
  return {
    group: count ? event.id : undefined,
    result: delivery
      ? { ...result, evidence: { ...result.evidence, ruleDelivery: delivery } }
      : result,
    manualOverrides: policy.manualOverrides,
    taskId,
    original,
  };
}
function zonedDate(timezone: string, parts: number[]) {
  if (parts.length === 1) return new TZDate(parts[0], timezone);
  const [year, month, day, hour = 0, minute = 0, second = 0] = parts;
  return new TZDate(year, month, day, hour, minute, second, timezone);
}
