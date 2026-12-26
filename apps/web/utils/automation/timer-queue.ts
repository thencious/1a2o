import { isSyncTrigger } from "./trigger-logic";
import "server-only";
import { triggersFor } from "./trigger-logic";
import { eventWindow as day } from "./delivery-window";
import { SafeError } from "@/utils/error";
import {
  readEncryptedJson,
  writeEncryptedJson,
} from "@/utils/storage/encrypted-json";
import { withFileLock } from "@/utils/storage/files.mjs";
import {
  availableActionIndices,
  runsLate,
  timerAt,
  timerPlan,
  timersIn,
  type TimerSpec,
} from "./timers";
import type { Domain, RuleEvent } from "./workspace";
import { hashId, workspaceFile, type WorkflowConfig } from "./workspace-store";

type Alarm = {
  id: string;
  spec: TimerSpec;
  setAt: number;
  at: number;
  item: RuleEvent;
};
type Queue = Record<string, Alarm>;

export function createAlarm(
  spec: TimerSpec,
  item: RuleEvent,
  execution: string,
  now = Date.now(),
): Alarm | null {
  const plan = timerPlan(spec, item, now);
  if (plan.status !== "set") return null;
  const { at } = plan;
  // Absolute timers follow an item through edits. Relative timers belong
  // to one invocation so two messages in a conversation can both fire.
  const id = hashId(
    spec.id,
    spec.anchor === "now" ? execution : (item.itemId ?? item.id),
  );
  const {
    steps,
    prepared,
    now: priorNow,
    requestId,
    timerId,
    scheduledAt,
    alarmId,
    ...context
  } = item;
  return { id, spec, setAt: now, at, item: context };
}
export function alarmEvent(source: Domain, alarm: Alarm) {
  const { spec, at, item, setAt, id } = alarm;
  return {
    trigger: `${source}.timer` as const,
    item: {
      ...item,
      id: hashId(id, at, setAt),
      timerId: spec.id,
      scheduledAt: at,
      alarmId: id,
      time: Math.max(at, setAt),
    },
  };
}
export function activeTimerSpecs(config: WorkflowConfig) {
  const definitions = new Map<string, { spec: TimerSpec; since: number }>();
  if (config.enabled) {
    for (const rule of config.rules) {
      if (
        !rule.enabled ||
        (config.syncPaused && triggersFor(rule).every((t) => isSyncTrigger(t)))
      )
        continue;
      for (const spec of timersIn([rule]))
        definitions.set(spec.id, { spec, since: config.since[rule.id] ?? 0 });
    }
    for (const spec of [...(config.mailboxTimers ?? [])])
      definitions.set(spec.id, { spec, since: 0 });
  }
  return definitions;
}
async function readQueue(path: string) {
  return (await readEncryptedJson<Queue>(path)) ?? {};
}
export async function setTimer(
  userId: string,
  source: Domain,
  spec: TimerSpec,
  item: RuleEvent,
  execution: string,
) {
  const alarm = createAlarm(spec, item, execution);
  if (!alarm) return null;
  const path = workspaceFile(userId, `timers-${source}`);
  await withFileLock(path, async () => {
    const queue = await readQueue(path);
    if (Object.keys(queue).length >= 20_000 && !queue[alarm.id])
      throw new SafeError(
        "Too many pending timers. Remove unused timer automations.",
      );
    queue[alarm.id] = alarm;
    await writeEncryptedJson(path, queue);
  });
  return alarm;
}

type LiveItem = { item: RuleEvent; completed?: number; checklist?: boolean };
export async function pendingTimers(
  userId: string,
  source: Domain,
  config: WorkflowConfig,
  rows?: LiveItem[],
  now = Date.now(),
  prune = true,
  // null confirms deletion. An inconclusive read leaves the timer pending.
  recover?: (item: RuleEvent) => Promise<LiveItem | null | undefined>,
) {
  const path = workspaceFile(userId, `timers-${source}`);
  const specs = activeTimerSpecs(config);
  const queue = await readQueue(path);
  const live = new Map(
    rows
      ?.filter((r) => !r.checklist)
      .map((r) => [r.item.itemId ?? r.item.id, r]),
  );
  const durable = new Set(
    config.rules.flatMap((rule) =>
      rule.enabled &&
      rule.timerId &&
      availableActionIndices(rule, runsLate).size
        ? [rule.timerId]
        : [],
    ),
  );
  const discard: Alarm[] = [];
  const pending: Alarm[] = [];
  for (const alarm of Object.values(queue)) {
    const { spec, item, at, setAt } = alarm;
    const current = specs.get(spec.id);
    const late = Math.max(at, setAt) < now - day;
    if (
      !current ||
      current.since > setAt ||
      (late && !durable.has(spec.id)) ||
      current.spec.anchor !== spec.anchor ||
      current.spec.offset !== spec.offset ||
      (current.spec.late ?? "now") !== (spec.late ?? "now") ||
      !!current.spec.estimate !== !!spec.estimate
    ) {
      discard.push(alarm);
      continue;
    }
    if ((source === "tasks" || source === "calendars") && item.itemId) {
      const row =
        live.get(item.itemId) ??
        (late && recover ? await recover(item) : undefined);
      if (!row) {
        // Partial calendar reads must never execute an unverified event or
        // permanently cancel a timer during a connector outage.
        if (row === null || (source === "tasks" && rows)) discard.push(alarm);
        continue;
      }
      if (
        (row.completed || undefined) !== item.completedAt ||
        timerAt(spec, row.item, setAt) !== timerAt(spec, item, setAt)
      ) {
        discard.push(alarm);
        continue;
      }
      const { title, text, ...latest } = row.item;
      // A writing step owns its result. Otherwise use the current title
      // and body so a rescheduled item cannot carry stale content.
      alarm.item = {
        ...item,
        ...latest,
        ...(!item.ai &&
          item.sourceText === undefined &&
          item.argument === undefined && { title, text }),
      };
    }
    pending.push(alarm);
  }
  if (prune) await acknowledgeTimers(userId, source, discard);
  return pending.sort((a, b) => a.at - b.at);
}
export async function acknowledgeTimers(
  userId: string,
  source: Domain,
  alarms: Alarm[],
) {
  if (!alarms.length) return;
  const path = workspaceFile(userId, `timers-${source}`);
  await withFileLock(path, async () => {
    const queue = await readQueue(path);
    let changed = false;
    for (const alarm of alarms) {
      if (
        queue[alarm.id]?.setAt !== alarm.setAt ||
        queue[alarm.id]?.at !== alarm.at
      )
        continue;
      delete queue[alarm.id];
      changed = true;
    }
    if (changed) await writeEncryptedJson(path, queue);
  });
}
