import "server-only";
import { preparePrompt } from "./prepare";
import { getCalendarMonth } from "@/utils/calendar/month-service";
import { contactDirectory } from "@/utils/contacts/directory";
import { contactValues, mergeContacts } from "@/utils/contacts/merge";
import { extractEmailAddress, extractNameFromEmail } from "@/utils/email";
import type { EmailForAction } from "@/utils/ai/types";
import type { Logger } from "@/utils/logger";
import { getTodoState } from "@/utils/todo/storage";
import { executeAction, runId } from "./execute";
import { uncheckedItems } from "./checklist";
import {
  automaticRule,
  domains,
  matchesFilters,
  triggerDomain,
  timedTrigger,
  type Domain,
  type Trigger,
  type RuleEvent,
} from "./workspace";
import {
  compareSnapshot,
  getWorkflows,
  handledRuns,
  hashId,
  ownsWorkspace,
  type WorkflowConfig,
} from "./workspace-store";

export type Observed = { trigger: Trigger; item: RuleEvent };
export function mailEvent(mail: EmailForAction, account: string): RuleEvent {
  return {
    id: hashId(account, mail.id),
    itemId: mail.id,
    title: mail.headers.subject || "(no subject)",
    text: (mail.textPlain || mail.snippet || "").slice(0, 8000),
    sender: extractNameFromEmail(mail.headers.from || ""),
    email: extractEmailAddress(mail.headers.from || ""),
    account,
    time: Number(mail.internalDate) || undefined,
  };
}

type SnapshotItem = {
  item: RuleEvent;
  version: string;
  completed?: number;
  skip?: boolean;
  created?: number;
  modified?: number;
  checklist?: boolean;
};
type Monitored = "tasks" | "notes" | "contacts" | "calendars";
async function snapshot(
  userId: string,
  domain: Monitored,
  logger: Logger,
  now: number,
  prime: boolean,
): Promise<SnapshotItem[]> {
  if (domain === "tasks" || domain === "notes") {
    const { tasks } = await getTodoState(userId, domain);
    return tasks.flatMap((t) => {
      if (!t.title.trim()) return [];
      const modified = Number(t.updatedAt) || t.createdAt;
      // Wait for an idle editor so a half-typed line never becomes a series of tasks.
      if (
        domain === "notes" &&
        !prime &&
        modified > now - 20_000 &&
        modified <= now
      )
        return [];
      const deadline = Number((t.deadline as { at?: unknown } | undefined)?.at);
      const start = Number.isFinite(deadline)
        ? new Date(deadline).toISOString()
        : undefined;
      const version =
        domain === "tasks" ? hashId(t.title, start) : hashId(t.title, t.notes);
      const result: SnapshotItem[] = [
        {
          item: {
            id: t.id,
            itemId: t.id,
            title: t.title,
            text: t.notes.slice(0, 8000),
            start,
          },
          created: t.createdAt,
          modified,
          version,
          completed: t.completedAt ?? undefined,
          skip: t.ruleAppendHash === version,
        },
      ];
      if (domain === "notes") {
        for (const text of uncheckedItems(t.notes)) {
          result.push({
            item: { id: hashId(t.id, text), title: t.title, text },
            version: hashId(text),
            modified,
            checklist: true,
            skip:
              t.ruleAppendHash === version ||
              (t.id.startsWith("rule-") && modified === t.createdAt),
          });
        }
      }
      return result;
    });
  }
  if (domain === "contacts") {
    const accounts = (await contactDirectory(userId)).accounts;
    return mergeContacts(accounts).map((person) => {
      const email = contactValues(person, "email");
      const network = person.profiles
        .map((p) => p.network)
        .sort()
        .join(", ");
      const text = [
        ...email,
        ...contactValues(person, "phoneNumber"),
        ...contactValues(person, "company"),
        ...contactValues(person, "position"),
      ]
        .sort()
        .join("\n");
      const account = person.profiles
        .flatMap((p) => p.sources.map((s) => s.account.name))
        .sort()
        .join(", ");
      return {
        item: {
          id: person.key,
          title: person.name,
          sender: person.name,
          email: email[0],
          network,
          account,
          text,
        },
        version: hashId(person.name, network, text),
      };
    });
  }
  const month = await getCalendarMonth(
    userId,
    new Date(now - 86_400_000).toISOString(),
    new Date(now + 31 * 86_400_000).toISOString(),
    logger,
  );
  return month.events.map((e) => {
    const c = month.calendars.find((c) => c.id === e.calendarKey);
    return {
      item: {
        id: hashId(e.calendarKey, e.id),
        itemId: `${e.calendarKey}:${e.id}`,
        title: e.title,
        text: [e.description, e.location, e.guests.join(", ")]
          .filter(Boolean)
          .join("\n")
          .slice(0, 8000),
        account: c?.accountEmail,
        network: c?.provider,
        start: e.start,
        end: e.end,
        email: e.guests.length === 1 ? e.guests[0] : undefined,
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
    };
  });
}

export function snapshotEvents(
  domain: Monitored,
  rows: SnapshotItem[],
  old: { at: number; items: Record<string, string> },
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
  } of rows) {
    if (skip) continue;
    const previous = old.items[hashId(item.id)];
    if (checklist) {
      if (old.at && !previous)
        events.push({
          trigger: "notes.checklist",
          item: { ...item, time: modified ?? now },
        });
      continue;
    }
    if (domain === "tasks" && completed) {
      events.push({
        trigger: "tasks.completed",
        item: { ...item, id: hashId(item.id, completed), time: completed },
      });
      continue;
    }
    const begin = Date.parse(item.start ?? "");
    const end = Date.parse(item.end ?? "");
    if (
      Number.isFinite(begin) &&
      (domain === "tasks" || domain === "calendars")
    )
      events.push({
        trigger: domain === "tasks" ? "tasks.due" : "calendars.starts",
        item: { ...item, time: begin, id: hashId(item.id, begin) },
      });
    if (domain === "calendars" && Number.isFinite(end))
      events.push({
        trigger: "calendars.ends",
        item: { ...item, time: end, id: hashId(item.id, end) },
      });
    if (
      domain === "calendars" &&
      (begin < now ||
        (previous === undefined &&
          (created ? created < old.at : begin > old.at + 31 * 86_400_000)))
    )
      continue;
    if (!old.at || previous === version) continue;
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
) {
  const now = Date.now();
  const rows = await snapshot(userId, domain, logger, now, prime);
  const index = Object.fromEntries(
    rows.map((row) => [hashId(row.item.id), row.version]),
  );
  const old = await compareSnapshot(userId, domain, index, domain === "tasks");
  return snapshotEvents(domain, rows, old, now);
}
export function eligibleEvents(
  config: WorkflowConfig,
  events: Observed[],
  now = Date.now(),
) {
  if (!config.enabled) return [];
  return config.rules.filter(automaticRule).flatMap((rule) =>
    events.flatMap(({ trigger, item }) => {
      if (trigger !== rule.trigger) return [];
      const scheduled = timedTrigger(trigger);
      const offset = scheduled
        ? (rule.minutes ?? 0) * 60_000 * (trigger === "calendars.ends" ? 1 : -1)
        : 0;
      const at = (item.time ?? now) + offset;
      if (
        !Number.isFinite(at) ||
        at < (config.since[rule.id] ?? now) ||
        at > now ||
        at < now - 86_400_000 ||
        !matchesFilters(rule, item)
      )
        return [];
      const prepare = preparePrompt(rule, item);
      return rule.actions.map((action, i) => ({
        prepare,
        action,
        source: triggerDomain(trigger),
        key: hashId(rule.id, trigger, i),
        name: rule.name,
        item,
      }));
    }),
  );
}

const nextScan = new Map<string, number>();
const busy = new Set<string>();
export async function activeConfigs(userId: string, logger: Logger) {
  const enabled = new Map<Domain, WorkflowConfig>();
  if (!ownsWorkspace(userId)) return enabled;
  await Promise.all(
    domains.map(async (domain) => {
      const config = await getWorkflows(userId, domain).catch(() => {
        logger.warn("Could not load rules", { domain });
        return null;
      });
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
) {
  await Promise.all(
    [...configs].map(async ([source, config]) => {
      const key = `${userId}:${source}`;
      try {
        const observed = events.filter(
          (e) => triggerDomain(e.trigger) === source,
        );
        if (
          source === "tasks" ||
          source === "notes" ||
          source === "contacts" ||
          source === "calendars"
        ) {
          if (busy.has(key) || (nextScan.get(key) ?? 0) > Date.now()) return;
          busy.add(key);
          try {
            observed.push(...(await observeSnapshot(userId, source, logger)));
            nextScan.set(
              key,
              Date.now() +
                (source === "calendars"
                  ? 120_000
                  : source === "contacts"
                    ? 60_000
                    : 15_000),
            );
          } finally {
            busy.delete(key);
          }
        }
        const matches = eligibleEvents(config, observed);
        if (!matches.length) return;
        if ((await getWorkflows(userId, source)).revision !== config.revision)
          return;
        const seen = await handledRuns(userId);
        for (const invocation of matches) {
          if (seen.has(runId(invocation))) continue;
          try {
            await executeAction(userId, invocation, logger);
          } catch {
            logger.warn("Workspace action failed", {
              source,
              action: invocation.action.kind,
            });
          }
        }
      } catch {
        logger.warn("Could not check workspace rules", { source });
      }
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
