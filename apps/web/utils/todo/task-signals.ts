import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { withFileLock } from "@/utils/storage/files.mjs";
import {
  activeTimerSpecs,
  alarmEvent,
  pendingTimers,
} from "@/utils/automation/timer-queue";
import {
  getWorkflows,
  hashId,
  ownsWorkspace,
  type WorkflowConfig,
} from "@/utils/automation/workspace-store";
import { eventWindow } from "@/utils/automation/delivery-window";
import { eligibleEvents } from "@/utils/automation/events";
import type { Domain, RuleEvent } from "@/utils/automation/workspace";
import { taskContext } from "@/utils/automation/task-context";
import type { getTodoState } from "./storage";

type Task = Awaited<ReturnType<typeof getTodoState>>["tasks"][number];
type Signal = {
  id: string;
  kind: "urgent" | "remind";
  taskId: string;
  due: number | null;
  estimate?: number;
  at: number;
  recordedAt?: number;
  alarmId?: string;
  timerId?: string;
  listener?: string;
  source: Domain;
};
function file(userId: string) {
  return userDataFile("todo", userId, "-signals");
}
async function read(userId: string) {
  return (await readEncryptedJson<Signal[]>(file(userId))) ?? [];
}

function signalFor(
  task: Task,
  kind: Signal["kind"],
  source: Domain,
  item: RuleEvent,
  listener?: string,
  now = Date.now(),
): Signal {
  const due =
    Number((task.deadline as { at?: number } | undefined)?.at) || null;
  const at = item.timerId ? (item.time ?? item.scheduledAt ?? now) : now;
  return {
    id: hashId(kind, task.id, at, due, item.alarmId, listener),
    recordedAt: now,
    kind,
    taskId: task.id,
    source,
    due,
    at,
    ...(item.timerId && {
      timerId: item.timerId,
      alarmId: item.alarmId,
      listener,
      estimate: Number(task.estimatedSeconds) || 0,
    }),
  };
}

// Automatic priority is an overlay. A timer must never overwrite the user's
// chosen priority or turn a UI refresh into a task edit.
export async function signalTask(
  userId: string,
  task: Task,
  kind: Signal["kind"],
  source: Domain,
  item: RuleEvent,
  listener?: string,
) {
  const signal = signalFor(task, kind, source, item, listener);
  await withFileLock(file(userId), async () => {
    const all = await read(userId);
    const remaining = all.filter(
      (s) =>
        s.id !== signal.id &&
        (s.kind === "urgent"
          ? s.taskId !== task.id || s.listener !== listener
          : currentReminder(s, Date.now())),
    );
    await writeEncryptedJson(file(userId), [...remaining, signal]);
  });
}

export async function taskSignals(
  userId: string,
  tasks: Task[],
  now = Date.now(),
  includePending = false,
) {
  const stored = await read(userId);
  if (!stored.length && !includePending) return [];
  const byId = new Map(
    tasks.filter((t) => !t.completedAt).map((t) => [t.id, t]),
  );
  const configs = new Map<Domain, WorkflowConfig>();
  const sources = new Set(stored.filter((s) => s.timerId).map((s) => s.source));
  if (includePending) sources.add("tasks");
  if (ownsWorkspace(userId))
    await Promise.all(
      Array.from(sources, async (source) =>
        configs.set(source, await getWorkflows(userId, source)),
      ),
    );
  const delivered = stored.filter((s) => {
    const task = byId.get(s.taskId);
    if (
      !task ||
      s.due !==
        (Number((task.deadline as { at?: number } | undefined)?.at) || null)
    )
      return false;
    if (s.kind === "remind") return currentReminder(s, now);
    if (!s.timerId) return true;
    const config = configs.get(s.source);
    if (!config?.enabled) return false;
    const current = activeTimerSpecs(config).get(s.timerId);
    if (!current) return false;
    // The client rechecks dependencies against unsaved edits. Only expose
    // an estimate dependency for a timer that actually uses the estimate.
    if (!current.spec.estimate) s.estimate = undefined;
    return (
      current.since <= (s.recordedAt ?? s.at) &&
      (!current.spec.estimate ||
        s.estimate === (Number(task.estimatedSeconds) || 0)) &&
      config.rules.some(
        (r) =>
          r.enabled &&
          r.id === s.listener &&
          (config.since[r.id] ?? 0) <= (s.recordedAt ?? s.at) &&
          r.timerId === s.timerId &&
          r.actions.some((a) => a.kind === "tasks.urgent"),
      )
    );
  });
  const config = configs.get("tasks");
  if (!includePending || !config?.enabled) return delivered;
  // ntfy can deliver during a PC shutdown. Only reserve delivery for a
  // deterministic first action. Conditions needing AI or earlier steps
  // must finish in the regular dispatcher before any notification leaves.
  const live = tasks.map((t) => ({
    completed: t.completedAt ?? undefined,
    item: taskContext(t),
  }));
  const alarms = await pendingTimers(userId, "tasks", config, live, now, false);
  for (const alarm of alarms) {
    const event = alarmEvent("tasks", alarm);
    for (const step of eligibleEvents(
      config,
      [event],
      Math.max(now, event.item.time ?? now),
    )) {
      if (
        step.prepare ||
        step.pipeline?.index ||
        step.action.transform ||
        step.action.kind !== "tasks.remind"
      )
        continue;
      const id = step.action.target ?? step.item.itemId;
      const task = id && byId.get(id);
      if (task)
        delivered.push(
          signalFor(task, "remind", "tasks", step.item, step.ruleId, now),
        );
    }
  }
  return delivered;
}

// An opted-in catch-up may have just run. Keep the scheduled time stable
// for deduplication against phone reservations made before the shutdown.
function currentReminder(signal: Signal, now: number) {
  return Math.max(signal.at, signal.recordedAt ?? 0) >= now - eventWindow;
}
