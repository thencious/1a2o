import { labelClaim, competingLabels } from "./rule-labels";
import { isMailEvent } from "./mail-triggers";
import { listensFor } from "./trigger-logic";
import {
  automaticRule,
  couldMatchFilters,
  matchesEvent,
  type RuleEvent,
  type Trigger,
  type Workflow,
} from "./workspace";

// A mailbox provider and the all-inboxes observer can both see the same
// message. Keep competing actions in one ordered plan, even if a rule
// connects several groups. Leave unrelated observers on their original feed.
const memberships = new WeakMap<
  readonly Workflow[],
  Map<string, Set<string>>
>();

export function sharedMailParticipants(
  rules: readonly Workflow[],
  mailboxId: string,
  direction: "Incoming" | "Outgoing",
) {
  let lookups = memberships.get(rules);
  if (!lookups) {
    lookups = new Map();
    memberships.set(rules, lookups);
  }
  const key = JSON.stringify([mailboxId, direction]);
  const cached = lookups.get(key);
  if (cached) return cached;
  const shared = direction === "Incoming" ? "mail.received" : "mail.sent";
  const joined = new Set<string>();
  type Claim = NonNullable<ReturnType<typeof labelClaim>>;
  const slots = new Set<Claim>();
  const pending = new Map<string, Claim[]>();
  for (const rule of rules) {
    if (!automaticRule(rule)) continue;
    const local =
      rule.mailboxId === mailboxId && listensFor(rule, "mail.inbox");
    if (
      local
        ? !couldMatchFilters(
            rule,
            { direction, mailStage: "Live" },
            "mail.inbox",
          )
        : !listensFor(rule, shared)
    )
      continue;
    const keys = rule.actions.flatMap(
      (action) => labelClaim(rule, action, { mailboxId }) ?? [],
    );
    if (local) for (const slot of keys) slots.add(slot);
    else if (keys.length) pending.set(rule.id, keys);
  }
  for (const slot of slots) {
    for (const [id, keys] of pending) {
      if (
        !keys.some(
          (key) =>
            key.destination === slot.destination && competingLabels(slot, key),
        )
      )
        continue;
      pending.delete(id);
      joined.add(id);
      for (const key of keys) slots.add(key);
    }
  }
  lookups.set(key, joined);
  return joined;
}

// Match the original, editable trigger and filters after resolving the
// delivery owner. Use the same trigger to derive stable run keys on retry.
export function deliveryTrigger(
  rules: readonly Workflow[],
  rule: Workflow,
  trigger: Trigger,
  item: RuleEvent,
  admitted = false,
): Trigger | undefined {
  const { direction, mailboxId } = item;
  if (
    rule.mailboxId ||
    !mailboxId ||
    (trigger !== "mail.inbox" && !isMailEvent(trigger)) ||
    (direction !== "Incoming" && direction !== "Outgoing") ||
    item.mailStage === "Historical"
  )
    return trigger;
  const actual = direction === "Incoming" ? "mail.received" : "mail.sent";
  if (!listensFor(rule, actual)) return trigger;
  if (trigger === "mail.inbox" && admitted) return actual;
  if (trigger !== "mail.inbox" && !item.threadId) return trigger;
  if (!sharedMailParticipants(rules, mailboxId, direction).has(rule.id))
    return trigger;
  return trigger === "mail.inbox" ? actual : undefined;
}

export function matchesDelivery(
  rules: readonly Workflow[],
  rule: Workflow,
  trigger: Trigger,
  item: RuleEvent,
  now = Date.now(),
  deferred?: "thread",
  admitted = false,
) {
  const effective = deliveryTrigger(rules, rule, trigger, item, admitted);
  return !!effective && matchesEvent(rule, effective, item, now, deferred);
}
