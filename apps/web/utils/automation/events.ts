import { claimCooldowns, type Cooldowns } from "./cooldown-store";
import { deliveryTrigger } from "./mail-delivery-scope";
import { hasFilters, triggersFor } from "./trigger-logic";
import "server-only";
import { hasPriority } from "./rule-priority";
import {
  isLabelAction,
  selectRuleActions,
  withLabelChoices,
} from "./rule-labels";
import { dependsOnMissing } from "./operation-input";
import { actionWindow, isEligible, isCurrent } from "./event-queue";
import { historical, refreshesLabel } from "./classification-results";
import { preparePrompt } from "./prepare";
import { matchConditions } from "./rule-matching";
import { stepsFor, type Invocation } from "./execute";
import {
  hashId,
  previousDecisions,
  sourceStamp,
  type WorkflowConfig,
} from "./workspace-store";
import {
  automaticRule,
  triggerDomain,
  type Workflow,
  type Trigger,
  type RuleEvent,
} from "./workspace";
// Literal filters and prompt conditions share the same order.
function hasCondition(rule: Workflow, trigger?: Trigger) {
  return Boolean(
    hasPriority(rule) ||
      rule.actions.some(isLabelAction) ||
      hasFilters(rule, trigger) ||
      rule.promptSteps?.includes("match"),
  );
}

export type Observed = {
  trigger: Trigger;
  item: RuleEvent;
  audience?: Record<string, number>;
  // Existing conditions still participate in priority when a
  // new rule subscribes. Only the new activations can produce actions.
  alreadyOffered?: string[];
  // A source may supply richer, read-only matching context and evidence such
  // as a saved sender correction. The conditions and actions stay in Rules.
  evidence?: { context?: string | Record<string, unknown>; matched?: string[] };
  // Apply filters on the known fields at capture. Recheck all filters once
  // the source has filled in this field, before any rule sees the item.
  deferred?: "thread";
  // Sync can refresh a label for historical content. It can never replay
  // commands or write into another tab for events before the rule existed.
  synced?: {
    sourceAt?: number;
    occurredAt?: number;
    occurrence?: string;
    context?: string;
    labels?: string[];
    revision: string;
    fingerprint: string;
    existing?: boolean;
    // Per-message deliveries cannot be replaced by a newer list snapshot.
    live?: boolean;
    held?: string[];
    resume?: string[];
    matches?: Record<string, string>;
  };
};

type Winners = Map<Observed, ReturnType<typeof selectRuleActions>["chosen"]>;

export function eligibleEvents(
  config: WorkflowConfig,
  events: Observed[],
  now = Date.now(),
  selection?: Winners | { resume: (step: Invocation) => boolean },
  held?: Cooldowns,
): Invocation[] {
  if (!config.enabled) return [];
  return config.rules.flatMap((rule) =>
    events.flatMap((event) => {
      const { item, synced } = event;
      const trigger = deliveryTrigger(
        config.rules,
        rule,
        event.trigger,
        item,
        !!event.audience,
      );
      if (!trigger || held?.get(event)?.has(rule.id)) return [];
      if (
        event.alreadyOffered?.includes(rule.id) ||
        !isCurrent(config, rule, event, now)
      )
        return [];
      // A recorded step has already won selection. Recheck current rules
      // and filters, but never admit a new step while recovering old work.
      const resuming = selection && "resume" in selection;
      const priority =
        hasPriority(rule) ||
        (selection instanceof Map &&
          selection.has(event) &&
          hasCondition(rule, trigger));
      const accepted =
        selection instanceof Map
          ? selection.get(event)?.get(rule.id)
          : undefined;
      if (!resuming && priority && !accepted) return [];
      const plan = withLabelChoices(rule);
      const available = actionWindow(event, now);
      const prepare = preparePrompt(rule, item, priority);
      const source = triggerDomain(trigger);
      const past = historical(event, config.since[rule.id] ?? now, now);
      const projection = (action: Workflow["actions"][number]) =>
        refreshesLabel(action, source);
      // Preserve original action numbers for template lookups, checkpoints and retries.
      const shared =
        triggersFor(rule).length > 1 ||
        (trigger === "messages.received" && (!synced || synced.occurredAt))
          ? sourceOccurrence(event)
          : undefined;
      const chain = stepsFor(plan.actions).map<Invocation>((step, i) => ({
        prepare,
        ...step,
        source,
        synced,
        key: shared
          ? hashId(rule.id, "alternative", i, config.since[rule.id])
          : trigger.endsWith(".scheduled")
            ? hashId(rule.id, trigger, i, config.since[rule.id])
            : hashId(rule.id, trigger, i),
        ruleId: rule.id,
        name: rule.name,
        item,
      }));
      const selected = retainSteps(chain, (step) => {
        if (resuming) return selection.resume(step);
        return (
          (!available || available(step.action)) &&
          (!past || projection(step.action)) &&
          (!accepted || accepted.has(step.pipeline!.index))
        );
      });
      // Reclassification can repeat. An effect belongs to its source occurrence.
      const occurrence =
        shared ??
        (synced && selected.some((s) => !projection(s.action))
          ? synced.occurrence
          : undefined);
      const labelEvent = hashId(trigger, occurrence ?? item.id);
      return selected.map((s) => ({ ...s, occurrence, labelEvent }));
    }),
  );
}

// Preview callers require a complete answer. A live dispatcher can instead
// run independent rules and retry only the undecided matches.
export async function planEvents(
  userId: string,
  config: WorkflowConfig,
  events: Observed[],
  now = Date.now(),
  preview = false,
) {
  const plan = await planDelivery(userId, config, events, now, preview);
  for (const failure of plan.unresolved.values()) throw failure.error;
  return plan.actions;
}

// Two items can share a request only if they pass the same filters and have
// the same eligible rules. Do not interpret a failed match as a negative
// result or choose a later exclusive rule before earlier decisions are known.
export async function planDelivery(
  userId: string,
  config: WorkflowConfig,
  events: Observed[],
  now = Date.now(),
  preview = false,
) {
  const unresolved = new Map<Observed, { error: unknown; rules: Workflow[] }>();
  const timed = preview
    ? []
    : config.rules.filter((rule) => rule.cooldownMs && automaticRule(rule));
  const held = await claimCooldowns(
    userId,
    timed.length
      ? events.flatMap((event) =>
          timed
            .filter(
              (rule) =>
                !event.alreadyOffered?.includes(rule.id) &&
                isEligible(config, rule, event, now),
            )
            .map((rule) => ({ event, rule })),
        )
      : [],
    now,
  );
  const grouped = new Set(
    config.rules
      .filter((r) => hasPriority(r) && automaticRule(r))
      .flatMap(triggersFor),
  );
  // Either feed can own a competing label. Include literal actions from both
  // sides in the decision even when only one rule has a priority setting.
  if (grouped.has("mail.received") || grouped.has("mail.sent"))
    grouped.add("mail.inbox");
  if (grouped.has("mail.inbox")) {
    grouped.add("mail.received");
    grouped.add("mail.sent");
  }
  const priority = config.rules.filter(
    (r) =>
      (preview || triggersFor(r).some((t) => grouped.has(t))) &&
      hasCondition(r) &&
      automaticRule(r),
  );
  if (!priority.length)
    return {
      actions: eligibleEvents(config, events, now, undefined, held),
      unresolved,
      held,
    };
  const winners: Winners = new Map();
  const identities = new Map<Observed, string>();
  let saved: Awaited<ReturnType<typeof previousDecisions>> | undefined;
  const groups = new Map<string, { rules: Workflow[]; events: Observed[] }>();
  for (const event of events) {
    if (!preview && !grouped.has(event.trigger)) continue;
    const candidates = priority.filter(
      (rule) =>
        !held.get(event)?.has(rule.id) &&
        hasCondition(rule, event.trigger) &&
        isEligible(config, rule, event, now),
    );
    if (!candidates.length) continue;
    if (!preview) saved ??= await previousDecisions(userId);
    const rules = candidates.filter((rule) => {
      const stamp =
        rule.skipUnchanged &&
        sourceStamp(rule, event.item, config.since[rule.id]);
      return !stamp || saved?.[stamp.key] !== stamp.version;
    });
    if (!rules.length) continue;
    const participants = rules.map((rule) => [rule.id, config.since[rule.id]]);
    const key = JSON.stringify(
      event.evidence?.matched?.length
        ? [participants, event.evidence.matched]
        : participants,
    );
    if (!preview) {
      const id = hashId("classification", event.trigger, event.item.id, key);
      if (saved && Object.hasOwn(saved, id)) {
        const ids = saved[id];
        const matches = new Set(Array.isArray(ids) ? ids : ids ? [ids] : []);
        winners.set(
          event,
          selectRuleActions(
            rules,
            (r) => matches.has(r.id),
            event.item,
            actionWindow(event, now),
          ).chosen,
        );
        continue;
      }
      identities.set(event, id);
    }
    const group = groups.get(key) ?? { rules, events: [] };
    group.events.push(event);
    groups.set(key, group);
  }
  for (const { rules, events: rows } of groups.values()) {
    for (let i = 0; i < rows.length; i += 10) {
      const page = rows.slice(i, i + 10);
      const results = await matchConditions(
        userId,
        rules,
        page,
        preview ? { mode: "preview" } : { mode: "live", identities, saved },
        now,
      );
      for (const { event, chosen, failure } of results) {
        winners.set(event, chosen);
        if (failure) unresolved.set(event, failure);
      }
    }
  }
  return {
    actions: eligibleEvents(config, events, now, winners, held),
    unresolved,
    held,
  };
}

// One provider change can be seen through several event feeds. Reserve
// the write against that change, not the delivery channel. A later message
// with identical text or a later edit must still get its own reservation.
function sourceOccurrence({ item, trigger }: Observed) {
  if (item.messageId && (item.chatId || item.mailboxId))
    return hashId(item.chatId ?? item.mailboxId, item.messageId);
  if (item.calendarKey && item.eventId && item.etag)
    return hashId(item.calendarKey, item.eventId, item.etag);
  if (
    item.itemId &&
    item.revision &&
    (trigger.endsWith(".scheduled") ||
      trigger.endsWith(".created") ||
      trigger.endsWith(".changed"))
  )
    return hashId(item.itemId, item.revision);
}

// Prune a plan without rebuilding the chain. This is also used when the mail
// provider can accept only one reply or a retry includes a subset of actions.
// An explicit undefined marks an intentionally absent step. A missing key
// still means a previous action has not completed.
export function retainSteps<T extends Invocation>(
  steps: T[],
  keep: (step: T) => boolean,
) {
  type Pipeline = NonNullable<Invocation["pipeline"]>;
  const chains = new Map<
    unknown[],
    { omitted: Set<number>; last?: Pipeline }
  >();
  return steps.filter((step) => {
    const pipeline = step.pipeline;
    if (!pipeline) return keep(step);
    const { values, index } = pipeline;
    let chain = chains.get(values);
    if (!chain) {
      chain = { omitted: new Set() };
      chains.set(values, chain);
    }
    if (
      !keep(step) ||
      (chain.omitted.size &&
        dependsOnMissing(step.action, index, chain.omitted))
    ) {
      chain.omitted.add(index);
      values[index] = undefined;
      return false;
    }
    if (chain.last) chain.last.last = false;
    pipeline.first = !chain.last;
    pipeline.last = true;
    chain.last = pipeline;
    return true;
  });
}
