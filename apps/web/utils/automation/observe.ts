import "server-only";
import { runInSequence } from "@/utils/storage/files.mjs";
import { eventWindow as day } from "./delivery-window";
import { calendarItems } from "./calendar-context";
import { taskContext } from "./task-context";
import {
  activeTimerSpecs,
  acknowledgeTimers,
  alarmEvent,
  pendingTimers,
} from "./timer-queue";
import type { Observed } from "./events";
import { drainObserved } from "./background";
import { sentMailSource } from "./mail-sent";
import { enqueueObserved, pendingTimerIds } from "./event-queue";

import { getCalendarMonth } from "@/utils/calendar/month-service";
import { contactDirectory } from "@/utils/contacts/directory";
import { mergeContacts } from "@/utils/contacts/merge";
import { contactRuleItem } from "./contact-context";
import type { Logger } from "@/utils/logger";
import { getTodoState } from "@/utils/todo/storage";
import { noteChecklist } from "./checklist";
import {
  automaticRule,
  automationDomains,
  triggerDomain,
  type Domain,
  type RuleEvent,
} from "./workspace";
import {
  compareSnapshot,
  getWorkflows,
  hashId,
  ownsWorkspace,
  type WorkflowConfig,
} from "./workspace-store";

type SnapshotItem = {
  item: RuleEvent;
  version: string;
  completed?: number;
  skip?: boolean;
  created?: number;
  modified?: number;
  checklist?: boolean;
  parentVersion?: string;
  deferred?: boolean;
};
type Monitored = "tasks" | "notes" | "contacts" | "calendars";
type SourceScan = {
  rows: SnapshotItem[];
  unavailable?: (item: RuleEvent) => boolean;
};
async function snapshot(
  userId: string,
  domain: Monitored,
  logger: Logger,
  now: number,
  prime: boolean,
  config?: WorkflowConfig,
): Promise<SourceScan> {
  if (domain === "tasks" || domain === "notes") {
    const { tasks, revision } = await getTodoState(userId, domain);
    const rows = tasks.flatMap((t) => {
      const modified = Number(t.updatedAt) || t.createdAt;
      // Wait for an idle editor so a half-typed line never becomes a series of tasks.
      if (
        domain === "notes" &&
        !prime &&
        modified > now - 20_000 &&
        modified <= now
      )
        return [{ item: taskContext(t), version: "", deferred: true }];
      if (!t.title.trim()) return [];
      const item = taskContext(t, revision);
      const version =
        domain === "tasks"
          ? hashId(t.title, item.start)
          : hashId(t.title, t.notes);
      const result: SnapshotItem[] = [
        {
          item,
          created: t.createdAt,
          modified,
          version,
          completed: t.completedAt ?? undefined,
          skip: t.ruleAppendHash === version,
        },
      ];
      if (domain === "notes") {
        for (const { key, text, repeated } of noteChecklist(t.id, t.notes)) {
          result.push({
            item: {
              id: hashId(...key),
              itemId: t.id,
              revision,
              title: t.title,
              text,
            },
            version: hashId(text),
            modified,
            checklist: true,
            parentVersion: repeated ? version : undefined,
            skip:
              t.ruleAppendHash === version ||
              (t.id.startsWith("rule-") && modified === t.createdAt),
          });
        }
      }
      return result;
    });
    return { rows };
  }
  if (domain === "contacts") {
    const accounts = (await contactDirectory(userId)).accounts;
    const rows = mergeContacts(accounts).map((person) => {
      const fields = contactRuleItem(person);
      const network = person.profiles
        .map((p) => p.network)
        .sort()
        .join(", ");
      const account = person.profiles
        .flatMap((p) => p.sources.map((s) => s.account.name))
        .sort()
        .join(", ");
      return {
        item: {
          id: person.key,
          ...fields,
          network,
          account,
        },
        version: hashId(person.name, network, fields.text),
      };
    });
    return { rows };
  }
  const timers = activeTimerSpecs(
    config ?? (await getWorkflows(userId, domain)),
  );
  const { from, to } = calendarWindow(
    now,
    Array.from(timers.values(), (t) => t.spec.offset),
  );
  const month = await getCalendarMonth(
    userId,
    new Date(from).toISOString(),
    new Date(to).toISOString(),
    logger,
  );
  return calendarScan(month);
}

function calendarScan(
  month: Awaited<ReturnType<typeof getCalendarMonth>>,
): SourceScan {
  const rows = calendarItems(month).map(({ event: e, fields }) => ({
    item: {
      ...fields,
      id: hashId(e.calendarKey, e.id),
      text: [e.description, e.location, e.guests.join(", ")]
        .filter(Boolean)
        .join("\n")
        .slice(0, 8000),
    },
    created: e.createdAt ? Date.parse(e.createdAt) : undefined,
    modified: e.modifiedAt ? Date.parse(e.modifiedAt) : undefined,
    version: hashId(
      e.title,
      e.description,
      e.location,
      e.start,
      e.end,
      e.guests,
    ),
  }));
  const calendars = new Set(month.unavailableCalendarIds);
  return {
    rows,
    unavailable: (item) =>
      (!!item.calendarKey && calendars.has(item.calendarKey)) ||
      !!month.unavailableAccounts?.some(
        ({ provider, email }) =>
          provider === item.network &&
          email.toLowerCase() === item.account?.toLowerCase(),
      ),
  };
}

// Include a day for catch-up on each side. Long lead times and follow-ups
// need to outlive the ordinary month view, including after an app restart.
export function calendarWindow(now: number, offsets: number[]) {
  return {
    from: now - day - Math.max(0, ...offsets) * 60_000,
    to: now + Math.max(31 * day, day - Math.min(0, ...offsets) * 60_000),
  };
}

export function snapshotEvents(
  domain: Monitored,
  rows: SnapshotItem[],
  old: {
    at: number;
    items: Record<string, string>;
    schedules?: Record<string, { id: string }>;
  },
  now: number,
) {
  const events: Observed[] = [];
  for (const {
    item,
    version,
    completed,
    skip,
    created,
    modified,
    checklist,
    parentVersion,
  } of rows) {
    if (skip) continue;
    const previous = old.items[hashId(item.id)];
    if (checklist) {
      // Existing snapshots only had one key per title. Baseline additional
      // identical lines in unchanged notes without replaying their actions.
      const unchanged =
        parentVersion && old.items[hashId(item.itemId)] === parentVersion;
      if (old.at && !previous && !unchanged)
        events.push({
          trigger: "notes.checklist",
          item: {
            ...item,
            id: hashId(item.id, old.at, modified),
            time: modified ?? now,
          },
        });
      continue;
    }
    if (domain === "tasks" && completed) {
      events.push({
        trigger: "tasks.completed",
        item: {
          ...item,
          id: hashId(item.id, completed),
          time: completed,
          completedAt: completed,
        },
      });
      continue;
    }
    const begin = Date.parse(item.start ?? "");
    const end = Date.parse(item.end ?? "");
    if (
      (domain === "tasks" || domain === "calendars") &&
      Number.isFinite(begin) &&
      (domain === "tasks" ||
        Math.max(begin, Number.isFinite(end) ? end : begin) >= now)
    ) {
      const identity =
        old.schedules?.[hashId(item.id)]?.id ??
        hashId(item.id, begin, end, item.estimatedSeconds);
      events.push({
        trigger: `${domain}.scheduled`,
        item: { ...item, time: now, id: identity },
      });
    }
    if (
      domain === "calendars" &&
      (begin < now ||
        (previous === undefined &&
          (created ? created < old.at : begin > old.at + 31 * 86_400_000)))
    )
      continue;
    if (
      !old.at ||
      previous === version ||
      previous === "created" ||
      (item.etag && previous === `etag:${item.etag}`)
    )
      continue;
    if (previous === undefined && item.id.startsWith("rule-")) continue;
    if (previous === undefined)
      events.push({
        trigger: `${domain}.created`,
        item: { ...item, time: created ?? now },
      });
    else
      events.push({
        trigger: `${domain}.changed`,
        item: {
          ...item,
          id: hashId(item.id, version, old.at),
          time: modified || now,
        },
      });
  }
  return events;
}

async function observeSnapshot(
  userId: string,
  domain: Monitored,
  logger: Logger,
  prime = false,
  config?: WorkflowConfig,
) {
  const now = Date.now();
  const { rows: scan, unavailable } = await snapshot(
    userId,
    domain,
    logger,
    now,
    prime,
    config,
  );
  const rows = scan.filter((row) => !row.deferred);
  const owners =
    domain === "notes"
      ? Object.fromEntries(
          rows.flatMap(({ item, checklist }) =>
            checklist && item.itemId
              ? [[hashId(item.id), hashId(item.itemId)]]
              : [],
          ),
        )
      : undefined;
  const index = Object.fromEntries(
    rows.map((row) => [hashId(row.item.id), row.version]),
  );
  const scheduled =
    domain === "tasks" || domain === "calendars"
      ? Object.fromEntries(
          rows.flatMap(({ item, completed }) =>
            !completed && item.start
              ? [
                  [
                    hashId(item.id),
                    hashId(item.start, item.end, item.estimatedSeconds),
                  ],
                ]
              : [],
          ),
        )
      : undefined;
  let events: Observed[] = [];
  await compareSnapshot(
    userId,
    domain,
    index,
    domain === "tasks" || (domain === "notes" && scan.length === rows.length),
    scheduled,
    config
      ? async (old) => {
          events = snapshotEvents(domain, rows, old, now);
          const schedules =
            old.schedules &&
            new Map(
              Object.values(old.schedules).map((snapshot) => [
                snapshot.id,
                snapshot,
              ]),
            );
          await enqueueObserved(userId, domain, config, events, schedules);
        }
      : undefined,
    owners,
  );
  return { rows, events, unavailable };
}
const nextScan = new Map<string, number>();
export async function activeConfigs(
  userId: string,
  logger: Logger,
  resume?: (domain: Domain) => void,
) {
  const enabled = new Map<Domain, WorkflowConfig>();
  if (!ownsWorkspace(userId)) return enabled;
  await Promise.all(
    automationDomains.map(async (domain) => {
      const config = await getWorkflows(userId, domain).catch(() => {
        logger.warn("Could not load automations", { domain });
        return null;
      });
      if (config?.rules.some((r) => r.promptReview?.state === "pending"))
        resume?.(domain);
      if (config?.enabled && config.rules.some(automaticRule))
        enabled.set(domain, config);
    }),
  );
  return enabled;
}

export async function processObserved(
  userId: string,
  configs: Map<Domain, WorkflowConfig>,
  events: Observed[],
  logger: Logger,
  force = false,
) {
  await Promise.all(
    [...configs].map(async ([source, config]) => {
      const key = `${userId}:${source}`;
      return runInSequence(`rules/${key}`, async () => {
        try {
          const observed = events.filter(
            (e) => triggerDomain(e.trigger) === source,
          );
          await enqueueObserved(userId, source, config, observed);
          let rows: SnapshotItem[] | undefined;
          let schedules: Set<string> | undefined;
          let unavailable: SourceScan["unavailable"];
          if (
            source === "tasks" ||
            source === "notes" ||
            source === "contacts" ||
            source === "calendars"
          ) {
            const scan = force || (nextScan.get(key) ?? 0) <= Date.now();
            if (!scan && (source === "tasks" || source === "calendars")) return;
            if (scan) {
              const snapshot = await observeSnapshot(
                userId,
                source,
                logger,
                false,
                config,
              );
              rows = snapshot.rows;
              unavailable = snapshot.unavailable;
              schedules = new Set(
                snapshot.events
                  .filter((e) => e.trigger.endsWith(".scheduled"))
                  .map((e) => e.item.id),
              );
              nextScan.set(
                key,
                Date.now() +
                  (source === "calendars"
                    ? 120_000
                    : source === "contacts"
                      ? 60_000
                      : 15_000),
              );
            }
          }
          await drainObserved(userId, source, config, logger, {
            schedules,
            unavailable,
            prepare:
              source === "mail"
                ? { "mail.inbox": sentMailSource(userId, config, logger) }
                : undefined,
          });
          if (
            !config.rules.some(
              (r) => r.timerId || r.actions.some((a) => a.timer),
            )
          )
            return;
          const now = Date.now();
          const pending = await pendingTimers(
            userId,
            source,
            config,
            rows,
            now,
            true,
            source === "calendars"
              ? recoverCalendarDay(userId, logger, unavailable)
              : undefined,
          );
          const due = pending.filter((a) => a.at <= now);
          const timers = new Map(
            due.map((alarm) => {
              const event = alarmEvent(source, alarm);
              return [event.item.id, event] as const;
            }),
          );
          await enqueueObserved(userId, source, config, [...timers.values()]);
          await drainObserved(userId, source, config, logger, {
            timers,
            unavailable,
          });
          if (
            due.length &&
            (await getWorkflows(userId, source)).revision === config.revision
          ) {
            const pending = await pendingTimerIds(userId, source);
            await acknowledgeTimers(
              userId,
              source,
              due.filter(
                (alarm) => !pending.has(alarmEvent(source, alarm).item.id),
              ),
            );
          }
        } catch (error) {
          logger.warn("Could not check workspace rules", { source });
          if (force) throw error;
        }
      });
    }),
  );
}

export async function primeSource(
  userId: string,
  source: Domain,
  logger: Logger,
) {
  if (
    source === "tasks" ||
    source === "notes" ||
    source === "contacts" ||
    source === "calendars"
  ) {
    await observeSnapshot(userId, source, logger, true);
    nextScan.delete(`${userId}:${source}`);
  }
}

// Late timers may reference events outside the regular calendar scan.
// Read just the original day, once per scan, without creating new triggers.
function recoverCalendarDay(
  userId: string,
  logger: Logger,
  unavailable: SourceScan["unavailable"],
) {
  const days = new Map<
    number,
    {
      calendars: Set<string>;
      items: Map<string, SnapshotItem>;
      unavailable: SourceScan["unavailable"];
    } | null
  >();
  return async (item: RuleEvent) => {
    const when = Date.parse(item.start ?? "");
    if (!Number.isFinite(when) || !item.calendarKey || unavailable?.(item))
      return;
    const from = Math.floor(when / day) * day;
    if (!days.has(from)) {
      const month = await getCalendarMonth(
        userId,
        new Date(from).toISOString(),
        new Date(from + day).toISOString(),
        logger,
      ).catch(() => {
        logger.warn("Could not verify earlier calendar timers");
        return null;
      });
      if (!month) {
        days.set(from, null);
        return;
      }
      const scan = calendarScan(month);
      days.set(from, {
        calendars: new Set(month.calendars.map((c) => c.id)),
        items: new Map(scan.rows.map((r) => [r.item.itemId ?? r.item.id, r])),
        unavailable: scan.unavailable,
      });
    }
    const scan = days.get(from);
    if (
      !scan?.calendars.has(item.calendarKey) ||
      scan.unavailable?.(item) ||
      !item.itemId
    )
      return;
    return scan.items.get(item.itemId) ?? null;
  };
}
