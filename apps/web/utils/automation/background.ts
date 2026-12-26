import "server-only";
import { eventWindow as day } from "./delivery-window";
import type { Logger } from "@/utils/logger";
import { withLockFile } from "@/utils/storage/files.mjs";
import {
  commitPredictions,
  recordMatch,
  refreshesLabel,
} from "./classification-results";
import {
  isEligible,
  isCurrent,
  withinDeliveryWindow,
  canObserve,
  deliveryFailures,
  type Job,
  queuePath,
  stillQueued,
  readQueue,
  updateQueue,
} from "./event-queue";
import { labelsSource } from "./action-catalog";
import { DeliveryExpired, RuleChanged, runInOrder } from "./rule-execution";
import { planDelivery, type Observed } from "./events";
import { executeAction, type Invocation } from "./execute";
import type { Domain } from "./workspace";
import { getRuleBook, type WorkflowConfig, type Run } from "./workspace-store";

const delays = [60_000, 300_000, 900_000, 3_600_000, 10_800_000];
export type PreparedEvent = {
  event: Observed;
  bind: (steps: Invocation[]) => Invocation[];
};
type Delivery = {
  userId: string;
  source: Domain;
  config: WorkflowConfig;
  logger: Logger;
  now: number;
  current?: {
    timers?: Map<string, Observed>;
    schedules?: Set<string>;
    unavailable?: (item: Observed["item"]) => boolean;
    syncOnly?: boolean;
    only?: Observed["trigger"] | readonly Observed["trigger"][];
    prepare?: Partial<
      Record<
        Observed["trigger"],
        (event: Observed) => Promise<PreparedEvent | null>
      >
    >;
  };
};

async function deliverStep(
  { userId, config, logger }: Delivery,
  job: Job,
  step: Invocation,
) {
  const { event, attempts } = job;
  const delay = delays[attempts];
  const outcome = await executeAction(
    userId,
    {
      ...step,
      background: {
        retryAt: delay ? Date.now() + delay : undefined,
        // Source labels are staged until the atomic publish below. Check
        // individual destinations at the effect, after any slow prompts.
        parentCheck:
          event.synced && !labelsSource(step.action, step.source)
            ? async () => {
                const queue = await readQueue(queuePath(userId, step.source));
                if (!stillQueued(queue, job)) throw new RuleChanged();
              }
            : undefined,
        // A prompt or a previous action can outlive the eligibility of
        // this step even when earlier steps can still be reconciled.
        eligible: (book, rule) => {
          const at = Date.now();
          if (!isCurrent(book, rule, event, at)) return false;
          if (!withinDeliveryWindow(rule, event, at, step.pipeline?.index))
            throw new DeliveryExpired();
          return true;
        },
      },
    },
    logger,
    config,
  );
  if (event.synced) {
    const status =
      outcome.status === "duplicate" ? outcome.previousStatus : outcome.status;
    if (status === "done" || status === "draft") recordMatch(event, step);
  }
  return outcome.status;
}

export async function drainObserved(
  userId: string,
  source: Domain,
  config: WorkflowConfig,
  logger: Logger,
  current?: Delivery["current"],
) {
  const context = { userId, source, config, logger, current, now: Date.now() };
  const path = queuePath(userId, source);
  const { now } = context;
  const snapshot = await readQueue(path);
  const timers = current?.timers;
  const candidates = Object.values(snapshot.jobs).filter(
    ({ event, next, queued }) =>
      next <= now &&
      // A partial scan cannot cancel a scheduled event. Keep its job in
      // place without consuming retry attempts or blocking healthy sources.
      !(
        queued >= now - day &&
        (event.item.alarmId || event.trigger.endsWith(".scheduled")) &&
        current?.unavailable?.(event.item)
      ) &&
      (!current?.only ||
        (typeof current.only === "string"
          ? event.trigger === current.only
          : current.only.includes(event.trigger))) &&
      (!current?.syncOnly || !!event.synced) &&
      (timers ? !!event.item.alarmId : !event.item.alarmId),
  );
  if (!candidates.length) return;
  const busy = "Another process is delivering this batch";
  try {
    await withLockFile(
      `${path}.worker.lock`,
      async () => {
        const latest = await readQueue(path);
        // An optional lookup must not hold ready events behind a model call.
        // Each event still runs all its rules in order. Reserve up to one
        // page per pass for missing details so neither group starves.
        const ready: Job[] = [];
        const lookups: Job[] = [];
        for (const { id } of candidates) {
          const job = latest.jobs[id];
          if (!job || job.next > now) continue;
          const field = job.event.deferred;
          if (field && !job.event.item[field]) {
            if (lookups.length < 10) lookups.push(job);
          } else if (ready.length < 100) ready.push(job);
          if (ready.length === 100 && lookups.length === 10) break;
        }
        const count = Math.min(ready.length, 100 - lookups.length);
        for (let index = 0; index < count; index += 10) {
          const page = ready.slice(index, Math.min(index + 10, count));
          if (!(await deliverPage(context, page))) return;
        }
        if (lookups.length) await deliverPage(context, lookups);
      },
      { waitMs: 0, busyMessage: busy },
    );
  } catch (error) {
    if (!(error instanceof Error && error.message === busy)) throw error;
  }
}

// A changed rule book leaves this page queued. The next pass re-evaluates
// eligibility using the original audience and skips committed action IDs.
async function deliverPage(context: Delivery, page: Job[]) {
  const { userId, source, config, current, logger, now } = context;
  const timers = current?.timers;
  const pending = new Map<string, Job>();
  const issues: Run[] = [];
  const failed = new Set<string>();
  const ready: Job[] = [];
  const prepared = new Map<Job, PreparedEvent>();
  for (const job of page) {
    const { event } = job;
    if (
      job.queued < now - day &&
      !(timers?.has(event.item.id) && canObserve(config, event, now).length)
    ) {
      issues.push(
        ...deliveryFailures(
          job,
          config,
          "failed",
          "Expired before processing. No further action will run.",
        ),
      );
      continue;
    }
    if (timers) {
      const live = timers.get(event.item.id);
      if (!live) {
        // A partial calendar response is not proof of cancellation.
        if (source === "calendars") pending.set(job.id, job);
        continue;
      }
      event.item = live.item;
    }
    if (
      current?.schedules &&
      event.trigger.endsWith(".scheduled") &&
      !current.schedules.has(event.item.id)
    )
      continue;
    if (
      event.synced &&
      (config.syncPaused || config.syncRevision !== event.synced.revision)
    )
      continue;
    const prepare = current?.prepare?.[event.trigger];
    if (prepare) {
      if (!canObserve(config, event, now).length) continue;
      try {
        const value = await prepare(event);
        if (!value) continue;
        prepared.set(job, value);
        ready.push(job);
      } catch {
        retry(job, "Could not load the event details.");
      }
      continue;
    }
    if (event.deferred && !event.item[event.deferred]) {
      if (canObserve(config, event, now).length)
        retry(job, "Could not load the event details.");
      continue;
    }
    if (
      event.synced ||
      config.rules.some((rule) => isEligible(config, rule, event, now))
    )
      ready.push(job);
  }
  function retry(job: Job, error?: string, waitingFor?: string[]) {
    const wait = delays[job.attempts];
    if (wait) {
      pending.set(job.id, {
        ...job,
        attempts: job.attempts + 1,
        next: Date.now() + wait,
        error,
        waitingFor,
      });
    } else if (error) {
      failed.add(job.id);
      issues.push(
        ...deliveryFailures(
          { ...job, waitingFor },
          config,
          "failed",
          `${error} Retry limit reached.`,
        ),
      );
    }
  }
  if (ready.length) {
    const plan = await planDelivery(
      userId,
      config,
      ready.map((j) => prepared.get(j)?.event ?? j.event),
      now,
    ).catch(() => {
      for (const job of ready) retry(job, "Could not check the prompt.");
      return null;
    });
    if ((await getRuleBook(userId, source)).revision !== config.revision)
      return false;
    if (plan) {
      for (const job of ready) {
        const readyEvent = prepared.get(job);
        const event = readyEvent?.event ?? job.event;
        if (event.synced) {
          // Only local labels can catch up on a later sync. Other actions
          // are never scheduled or sent after their trigger was skipped.
          const blocked = plan.held.get(event);
          event.synced.held = blocked
            ? config.rules
                .filter(
                  (rule) =>
                    blocked.has(rule.id) &&
                    rule.actions.some((action) =>
                      refreshesLabel(action, source),
                    ),
                )
                .map((rule) => rule.id)
            : undefined;
        }
        const incomplete = plan.unresolved.get(event);
        if (incomplete)
          retry(
            job,
            "Could not check the prompt.",
            incomplete.rules.map((r) => r.id),
          );
        const matched = plan.actions.filter((a) => a.item === event.item);
        await runInOrder(
          readyEvent ? readyEvent.bind(matched) : matched,
          async (action) => {
            const status = await deliverStep(
              context,
              { ...job, event },
              action,
            );
            if (status === "retrying" && !pending.has(job.id)) retry(job);
            return status;
          },
          (action) =>
            logger.warn("Could not complete a background rule action", {
              source,
              action: action.action.kind,
            }),
        );
        if ((await getRuleBook(userId, source)).revision !== config.revision)
          return false;
      }
    }
  }
  await updateQueue(queuePath(userId, source), async (queue) => {
    // Snapshot replacement and publishing share this short lock. No
    // provider call or model inference holds the queue lock.
    if (source === "messages" || source === "calendars") {
      const synced = ready.filter(
        (j) => j.event.synced && stillQueued(queue, j),
      );
      const retryTimes = synced.flatMap((j) =>
        pending.get(j.id)?.error
          ? [Math.min(pending.get(j.id)!.next, Date.now() + 60_000)]
          : [],
      );
      await commitPredictions(
        userId,
        source,
        synced
          .filter((j) => !pending.has(j.id) && !failed.has(j.id))
          .map((j) => j.event),
        retryTimes.length ? Math.min(...retryTimes) : undefined,
      );
    }
    for (const row of page) {
      if (!stillQueued(queue, row)) continue;
      const next = pending.get(row.id);
      if (next) {
        const field = next.event.deferred;
        if (
          !field ||
          next.event.item[field] ||
          !queue.jobs[row.id].event.item[field]
        )
          queue.jobs[row.id] = next;
      } else {
        delete queue.jobs[row.id];
        if (!row.event.synced?.held?.length) queue.done[row.id] = Date.now();
      }
    }
    queue.issues.push(...issues);
    return true;
  });
  return true;
}
