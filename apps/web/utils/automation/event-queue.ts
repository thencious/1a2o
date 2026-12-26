import { legacyMessageEvent } from "./upgrade";
import { isSyncTrigger } from "./trigger-logic";
import "server-only";
import { matchesDelivery } from "./mail-delivery-scope";
import { eventWindow as day } from "./delivery-window";
import { SafeError } from "@/utils/error";
import {
  readEncryptedJson,
  writeEncryptedJson,
} from "@/utils/storage/encrypted-json";
import { withFileLock } from "@/utils/storage/files.mjs";
import {
  triggerDomain,
  timerTrigger,
  automaticRule,
  type Domain,
  type Workflow,
} from "./workspace";
import {
  getWorkflows,
  hashId,
  workspaceFile,
  type WorkflowConfig,
  type ScheduleSnapshot,
  type Run,
} from "./workspace-store";
import type { Observed } from "./events";
import { availableActionIndices, runsLate } from "./timers";
import {
  olderSnapshot,
  syncVersion,
  historical,
  refreshesLabel,
} from "./classification-results";

// A late timer can only offer opted-in actions. Ordinary stale events cannot
// claim labels or write anything, even when carrying a copied alarm id.
export function actionWindow({ trigger, item }: Observed, now: number) {
  if ((item.time ?? now) >= now - day) return;
  return item.alarmId && timerTrigger(trigger) ? runsLate : () => false;
}

export function isCurrent(
  config: WorkflowConfig,
  rule: Workflow,
  event: Observed,
  now: number,
  deferred?: Observed["deferred"],
) {
  const { trigger, item, audience } = event;
  if (
    !config.enabled ||
    (event.synced?.resume && !event.synced.resume.includes(rule.id)) ||
    (audience &&
      (!Object.hasOwn(audience, rule.id) ||
        audience[rule.id] !== config.since[rule.id])) ||
    (isSyncTrigger(trigger) && config.syncPaused) ||
    !automaticRule(rule) ||
    (historical(event, config.since[rule.id] ?? now, now) &&
      !rule.actions.some((action) =>
        refreshesLabel(action, triggerDomain(trigger)),
      )) ||
    !matchesDelivery(
      config.rules,
      rule,
      trigger,
      item,
      now,
      deferred,
      !!audience,
    )
  )
    return false;
  const at = item.time ?? now;
  return (
    Number.isFinite(at) && at >= (config.since[rule.id] ?? now) && at <= now
  );
}

export function isEligible(
  config: WorkflowConfig,
  rule: Workflow,
  event: Observed,
  now: number,
  stepIndex?: number,
  deferred?: Observed["deferred"],
) {
  return (
    isCurrent(config, rule, event, now, deferred) &&
    withinDeliveryWindow(rule, event, now, stepIndex)
  );
}

export function withinDeliveryWindow(
  rule: Workflow,
  event: Observed,
  now: number,
  stepIndex?: number,
) {
  const available = actionWindow(event, now);
  if (!available) return stepIndex === undefined || !!rule.actions[stepIndex];
  const allowed = availableActionIndices(rule, available);
  return stepIndex === undefined ? allowed.size > 0 : allowed.has(stepIndex);
}

export function canObserve(
  config: WorkflowConfig,
  event: Observed,
  now: number,
) {
  return config.rules.filter((rule) =>
    isEligible(config, rule, event, now, undefined, event.deferred),
  );
}

export type Job = {
  id: string;
  event: Observed;
  queued: number;
  attempts: number;
  next: number;
  error?: string;
  waitingFor?: string[];
};
type Queue = {
  jobs: Record<string, Job>;
  done: Record<string, number>;
  issues: Run[];
};

// A connector can replace a queued snapshot while the previous prompt runs.
// Check the same admission before a write and under the final commit lock.
export function stillQueued(queue: Queue, job: Job) {
  const current = queue.jobs[job.id];
  return (
    !!current &&
    current.queued === job.queued &&
    (!job.event.synced || current.event.item.time === job.event.item.time)
  );
}

export function queuePath(userId: string, domain: Domain) {
  return workspaceFile(userId, `background-${domain}`);
}
export async function readQueue(path: string): Promise<Queue> {
  const queue = (await readEncryptedJson<Queue>(path)) ?? {
    jobs: {},
    done: {},
    issues: [],
  };
  for (const job of Object.values(queue.jobs)) {
    if (legacyMessageEvent(job.event.trigger))
      job.event.trigger = "messages.received";
  }
  return queue;
}
export async function updateQueue(
  path: string,
  apply: (queue: Queue) => boolean | Promise<boolean>,
) {
  return withFileLock(path, async () => {
    const state = await readQueue(path);
    if (!(await apply(state))) return;
    const now = Date.now();
    state.done = Object.fromEntries(
      Object.entries(state.done)
        .filter(([, at]) => at > now - day)
        .slice(-20_000),
    );
    state.issues = state.issues.slice(-100);
    await writeEncryptedJson(path, state);
  });
}

// A message observed by the background listener and the conversation list
// is the same event. Stage its labels in the same snapshot store so neither
// path needs a second classification, even when the interval is off.
function messageObservation(event: Observed, config: WorkflowConfig): Observed {
  const { item, trigger } = event;
  if (
    trigger !== "messages.received" ||
    event.synced ||
    !item.chatId ||
    !item.messageId ||
    !item.time ||
    !config.syncRevision
  )
    return event;
  return {
    ...event,
    item: { ...item, itemId: item.chatId, contextTime: item.time },
    synced: {
      live: true,
      sourceAt: item.time,
      occurredAt: item.time,
      occurrence: hashId(item.chatId, item.time),
      revision: config.syncRevision,
      fingerprint: hashId(item.chatId, item.messageId, item.title, item.text),
    },
  };
}

// Commit the input before advancing any connector or snapshot cursor. Keep
// the activation times so a later edit cannot authorize a past observation.
export async function enqueueObserved(
  userId: string,
  domain: Domain,
  config: WorkflowConfig,
  events: Observed[],
  schedules?: ReadonlyMap<string, ScheduleSnapshot>,
) {
  const now = Date.now();
  const additions: Job[] = [];
  for (const input of events) {
    if (triggerDomain(input.trigger) !== domain) continue;
    const event = messageObservation(input, config);
    const audience = Object.fromEntries(
      canObserve(config, event, now).map((r) => [
        r.id,
        config.since[r.id] ?? 0,
      ]),
    );
    const candidates = Object.entries(audience);
    if ((!event.synced || event.synced.live) && !candidates.length) continue;
    // Schedules stay visible for much longer than the bounded run log.
    // Remember admissions alongside the source version. The snapshot is
    // committed only after the queue has accepted the batch.
    const schedule = schedules?.get(event.item.id);
    let alreadyOffered: string[] | undefined;
    if (schedule) {
      const prior = schedule.offered;
      alreadyOffered = candidates.flatMap(([id, since]) =>
        prior?.[id] === since ? [id] : [],
      );
      if (alreadyOffered.length === candidates.length) continue;
      schedule.offered = { ...prior, ...audience };
    }
    const { chatId, messageId } = event.item;
    const identity =
      event.trigger === "messages.received" &&
      chatId &&
      messageId &&
      event.synced?.occurredAt
        ? hashId(chatId, messageId)
        : event.item.id;
    const id = hashId(event.trigger, identity, candidates.sort());
    additions.push({
      id,
      event: {
        ...event,
        audience,
        ...(alreadyOffered?.length && { alreadyOffered }),
      },
      queued: now,
      attempts: 0,
      next: now,
    });
  }
  if (!additions.length) return;
  await updateQueue(queuePath(userId, domain), (queue) => {
    let changed = false;
    for (const job of additions) {
      if (queue.done[job.id]) continue;
      const prior = queue.jobs[job.id];
      if (prior) {
        const field = job.event.deferred;
        if (field && job.event.item[field] && !prior.event.item[field]) {
          prior.event.item[field] = job.event.item[field];
          prior.next = now;
          changed = true;
        }
        continue;
      }
      if (job.event.synced && !job.event.synced.live) {
        const pending = Object.values(queue.jobs).filter(
          (prior) =>
            prior.event.synced &&
            !prior.event.synced.live &&
            prior.event.item.itemId === job.event.item.itemId,
        );
        const version = syncVersion(job.event);
        if (
          pending.some((prior) =>
            olderSnapshot(version, syncVersion(prior.event)),
          )
        )
          continue;
        for (const prior of pending) delete queue.jobs[prior.id];
      }
      queue.jobs[job.id] = job;
      changed = true;
    }
    if (Object.keys(queue.jobs).length > 10_000)
      throw new SafeError(
        "Too many pending events. Check the automation history.",
      );
    return changed;
  });
}

export async function persistObservations(
  userId: string,
  configs: Map<Domain, WorkflowConfig>,
  events: Observed[],
) {
  if (!events.length) return;
  await Promise.all(
    [...configs].map(([domain, config]) =>
      enqueueObserved(userId, domain, config, events),
    ),
  );
}
export function deliveryFailures(
  job: Job,
  config: WorkflowConfig,
  status: "retrying" | "failed",
  detail: string,
): Run[] {
  // Source lookup failures affect the whole audience. A failed match only
  // holds up the rules that still need that decision, even after a restart.
  const waiting = new Set(
    job.waitingFor ?? Object.keys(job.event.audience ?? {}),
  );
  return config.rules
    .filter((r) => waiting.has(r.id))
    .map((rule) => ({
      id: hashId(job.id, rule.id),
      name: rule.name,
      source: triggerDomain(job.event.trigger),
      at: job.queued,
      title: job.event.item.title.slice(0, 250),
      status,
      action: rule.actions[0].kind,
      detail,
    }));
}

export async function deliveryIssues(userId: string, domain: Domain) {
  const queue = await readQueue(queuePath(userId, domain));
  const failures = queue.issues;
  const pending = Object.values(queue.jobs).filter((j) => j.error);
  if (pending.length) {
    const config = await getWorkflows(userId, domain);
    for (const job of pending) {
      failures.push(
        ...deliveryFailures(
          job,
          config,
          "retrying",
          `${job.error} Retrying at ${new Date(job.next).toLocaleTimeString()}.`,
        ),
      );
    }
  }
  return failures;
}

export async function pendingTimerIds(userId: string, source: Domain) {
  const { jobs } = await readQueue(queuePath(userId, source));
  return new Set(
    Object.values(jobs)
      .filter((j) => j.event.item.alarmId)
      .map((j) => j.event.item.id),
  );
}
