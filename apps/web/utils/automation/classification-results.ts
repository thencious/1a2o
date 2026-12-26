import "server-only";
import { createHash } from "node:crypto";
import type { Observed } from "./events";
import type { Workflow, Domain } from "./workspace";
import { labelsSource } from "./action-catalog";
import { update, applyLabels, trimAssignments } from "./label-store";
import { labelGroups } from "./rule-labels";
import { hashId, labelRulesFor } from "./workspace-store";
import type {
  RuleDomain,
  RuleResult,
  RuleItem,
  SnapshotVersion,
} from "./local-rules";
import type { Invocation } from "./execute";

export function fingerprint(item: RuleItem) {
  return createHash("sha256").update(JSON.stringify(item)).digest("hex");
}
// Judge clock skew at capture, once. A retry must not turn a future-dated
// item into a new event, or let its timestamp suppress subsequent updates.
export function observedTime(time: number | undefined, observedAt: number) {
  return time && Number.isFinite(time) && time <= observedAt + 60_000
    ? time
    : undefined;
}

// Prefer the provider timestamp, then the time the source was observed.
// Completion time measures AI latency and must never order source changes.
export function sourceTime(
  domain: RuleDomain,
  item: RuleItem,
  observedAt: number,
  modifiedAt?: number,
) {
  const time = domain === "messages" ? Date.parse(item.version) : undefined;
  return observedTime(time, observedAt) ?? observedTime(modifiedAt, observedAt);
}
export function olderSnapshot(
  incoming: SnapshotVersion,
  prior?: SnapshotVersion,
) {
  if (!prior) return false;
  if (
    incoming.sourceAt &&
    prior.sourceAt &&
    incoming.sourceAt !== prior.sourceAt
  )
    return incoming.sourceAt < prior.sourceAt;
  return (
    (incoming.observedAt ?? Number.POSITIVE_INFINITY) < (prior.observedAt ?? 0)
  );
}
// The background listener has full text while the list has a preview.
// The same provider timestamp and title identify the first list snapshot.
export function sameSnapshot(
  prior: RuleResult | undefined,
  item: RuleItem,
  revision: string,
) {
  return (
    prior?.revision === revision &&
    (prior.fingerprint === fingerprint(item) ||
      (!!prior.liveTitle &&
        prior.sourceAt === Date.parse(item.version) &&
        prior.liveTitle === hashId(item.title)))
  );
}

// Sync can recover labels from earlier history. A historical observation
// must never use up the next real event's interval for another action.
export function historical(event: Observed, since: number, now: number) {
  if (!event.synced) return false;
  const occurred = observedTime(
    event.synced.occurredAt,
    event.item.time ?? now,
  );
  return !occurred || occurred < since || !!event.synced.resume;
}
export function refreshesLabel(
  action: Workflow["actions"][number],
  source: Domain,
) {
  return labelsSource(action, source) && !action.transform;
}

export function syncVersion(event: Observed): SnapshotVersion {
  return { sourceAt: event.synced?.sourceAt, observedAt: event.item.time };
}
export function recordMatch(event: Observed, invocation: Invocation) {
  const { synced } = event;
  if (!synced || !invocation.ruleId) return;
  synced.matches ??= {};
  synced.matches[invocation.ruleId] = invocation.name;
  const action = invocation.action;
  if (labelsSource(action, invocation.source) && action.label) {
    synced.labels ??= [];
    if (!synced.labels.includes(action.label)) synced.labels.push(action.label);
  }
}

// Publish every label together, after all matching rules have run. A delayed
// result cannot replace a fresher prediction or a manual assignment.
export async function commitPredictions(
  userId: string,
  domain: RuleDomain,
  events: Observed[],
  retryAt?: number,
) {
  if (!events.length && !retryAt) return;
  await update(userId, domain, async (current) => {
    if (!current.enabled) return;
    const definitions = events.some((e) => e.synced?.labels?.length)
      ? await labelRulesFor(userId, domain, current.config)
      : [];
    for (const event of events) {
      const { synced, item } = event;
      const id = item.itemId;
      if (!synced || !id || synced.revision !== current.revision) continue;
      const prior = current.results[id];
      const version = syncVersion(event);
      if (
        olderSnapshot(version, prior) ||
        (!synced.resume &&
          prior?.revision === current.revision &&
          prior.fingerprint === synced.fingerprint)
      )
        continue;
      const deferred =
        !!synced.held?.length &&
        Object.keys(event.audience ?? {}).every((id) =>
          synced.held?.includes(id),
        );
      const at = new Date(Date.now()).toISOString();
      const { fingerprint, revision, matches = {} } = synced;
      // A later match may finish on the first pass while an earlier one is
      // retried. Publish in book order, never completion or object-key order.
      const matched = current.config.rules.filter((rule) =>
        Object.hasOwn(matches, rule.id),
      );
      const actual = new Set(synced.labels);
      const ordered = matched.flatMap((rule) =>
        rule.actions.flatMap((action) =>
          labelsSource(action, domain) &&
          action.label &&
          actual.has(action.label)
            ? [action.label]
            : [],
        ),
      );
      const labels = [...new Set([...ordered, ...actual])];
      applyLabels(current, id, labels, labelGroups(definitions, domain, id), {
        observedAt: item.time ?? Date.now(),
      });
      current.results[id] = {
        ...version,
        fingerprint,
        ...(synced.live && { liveTitle: hashId(item.title) }),
        ...(synced.held?.length && { held: synced.held }),
        occurrence: synced.occurrence,
        revision,
        labels:
          deferred && prior
            ? (prior.labels ?? (prior.label ? [prior.label] : []))
            : labels,
        ruleIds: deferred ? prior?.ruleIds : matched.map((r) => r.id),
        at: deferred && prior ? prior.at : at,
      };
      if (deferred) continue;
      current.history.unshift({
        id,
        title: item.title,
        label: labels.join(" · ") || null,
        ruleName:
          matched.map((r) => r.name).join(" · ") || "No matching automation",
        at,
      });
    }
    trimAssignments(current);
    current.history = current.history.slice(0, 200);
    const entries = Object.entries(current.results);
    if (entries.length > 10_000)
      current.results = Object.fromEntries(
        entries.sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 10_000),
      );
    current.lastError = retryAt
      ? "Classification couldn’t finish. It will retry automatically."
      : undefined;
    current.retryAt = retryAt ?? 0;
  });
}
