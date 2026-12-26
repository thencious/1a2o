import {
  matchesValue,
  triggerGroups,
  triggerExpression,
  type TriggerGroup,
  type TriggerFilter,
} from "./trigger-logic";
import type { Domain, Trigger, RuleAction } from "./workspace";

export const mailEventNames = {
  "mail.received": "New email",
  "mail.sent": "Sent email",
} as const;
const directions = {
  "mail.received": "Incoming",
  "mail.sent": "Outgoing",
} as const;
type MailEvent = keyof typeof mailEventNames;

export function isMailEvent(trigger: string): trigger is MailEvent {
  return Object.hasOwn(mailEventNames, trigger);
}
export function eventDirection(trigger: Trigger) {
  return trigger === "mail.received" || trigger === "mail.sent"
    ? directions[trigger]
    : undefined;
}
export function mailScopeName(scoped: boolean) {
  return scoped ? "This inbox" : "All inboxes";
}
export function filterFieldLabel(
  trigger: Trigger | Domain,
  field: string,
  label: string,
) {
  if ((trigger === "messages" || trigger === "mail") && field === "sender")
    return "Sender";
  if (trigger === "messages" && field === "direction") return "Direction";
  if (trigger === "mail" || trigger.startsWith("mail.")) {
    if (field === "title") return "Subject";
    if (field === "any") return "Subject or text";
  }
  return label;
}
export function filterValueLabel(field: string, value: string) {
  if (field !== "direction") return value;
  if (value === "Incoming") return mailEventNames["mail.received"];
  if (value === "Outgoing") return mailEventNames["mail.sent"];
  return value;
}

// One mailbox gets thread history and processing-stage information from the
// mailbox feed. Its delivery ID and decision log must survive an editor round trip.
export function scopedTrigger(trigger: Trigger, scoped: boolean): Trigger {
  return scoped && eventDirection(trigger) ? "mail.inbox" : trigger;
}
export function sampleMailEvent(trigger: Trigger, mailboxId?: string) {
  return {
    trigger: scopedTrigger(trigger, !!mailboxId),
    item: { mailboxId, direction: eventDirection(trigger) },
  };
}
export function visibleGroups(
  rule: Parameters<typeof triggerGroups>[0],
): TriggerGroup[] {
  return triggerGroups(rule).flatMap((group) => {
    if (group.trigger !== "mail.inbox") return [group];
    const direction = group.filters.filter((f) => f.field === "direction");
    const filters = group.filters.filter((f) => f.field !== "direction");
    const matches = (["mail.received", "mail.sent"] as const).filter((t) =>
      direction.every((f) => matchesValue(directions[t].toLowerCase(), f)),
    );
    // Preserve an unsatisfiable legacy expression until the user fixes it.
    if (!matches.length) return [group];
    return matches.map((trigger) => ({ trigger, filters }));
  });
}

export function storeGroups(groups: TriggerGroup[], mailboxId?: string) {
  const stored = groups.map((group) => {
    const direction = eventDirection(group.trigger);
    if (!mailboxId || !direction) return group;
    const filter: TriggerFilter = {
      field: "direction",
      operator: "equals",
      value: direction,
    };
    return {
      trigger: "mail.inbox" as const,
      filters: [filter, ...group.filters],
    };
  });
  return { ...triggerExpression(stored), mailboxId };
}

export function eventTitle(trigger: Trigger, scoped: boolean) {
  if (!isMailEvent(trigger)) return;
  return `${mailEventNames[trigger]} · ${mailScopeName(scoped)}`;
}

// The event identifies both the account and its message. Never borrow the
// account of the window that happens to be open when a rule runs.
export function actionMailbox(
  source: Domain,
  action: Pick<RuleAction, "target">,
  mailboxId?: string,
) {
  return action.target || (source === "mail" ? mailboxId : undefined);
}
