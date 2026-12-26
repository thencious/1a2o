import { storeGroups, visibleGroups, eventDirection } from "./mail-triggers";
import {
  matchesValue,
  negated,
  type TriggerFilter,
  type TriggerGroup,
} from "./trigger-logic";
import type { RuleAction, Workflow } from "./workspace";

// Only the v5 reader understands the retired selector and its paired comparison.
// No saved rule needs a second event, a second model pass or a status on an action.
const oldLabels = {
  TO_REPLY: "To Reply",
  AWAITING_REPLY: "Awaiting Reply",
  FYI: "FYI",
  ACTIONED: "Actioned",
};
type OldAction = RuleAction & { threadStatus?: keyof typeof oldLabels };
type OldFilter = Omit<TriggerFilter, "field"> & {
  field: TriggerFilter["field"] | "conversationStatus";
  where?: TriggerFilter;
};
function labelNames(rules: Workflow[], mailboxId?: string) {
  const names = new Map<string, Set<string>>();
  for (const rule of rules) {
    if (mailboxId && rule.mailboxId !== mailboxId) continue;
    for (const {
      threadStatus,
      kind,
      label,
      target,
    } of rule.actions as OldAction[]) {
      if (!threadStatus || kind !== "mail.label" || !label || target) continue;
      const key = oldLabels[threadStatus];
      if (!names.has(key)) names.set(key, new Set());
      names.get(key)?.add(label);
    }
  }
  return new Map(
    Object.values(oldLabels).map((key) => {
      const choices = names.get(key);
      return [key, choices?.size === 1 ? [...choices][0] : key];
    }),
  );
}

// Evaluate the finite old choices once. AND NOT (choice AND comparison)
// negates the comparison only for the choice it belongs to.
function convertGroup(
  group: TriggerGroup,
  names: Map<string, string>,
): TriggerGroup[] {
  const old = group.filters as OldFilter[];
  if ((group.trigger as string) !== "mail.status")
    return [
      {
        ...group,
        filters: old.map(({ field, ...f }) =>
          field === "conversationStatus"
            ? { ...f, field: "labels", value: names.get(f.value) ?? f.value }
            : { ...f, field },
        ),
      },
    ];
  const result: TriggerGroup[] = [];
  for (const trigger of ["mail.received", "mail.sent"] as const) {
    for (const [previous, label] of names) {
      const filters: TriggerFilter[] = [
        { field: "labels", operator: "equals", value: label },
      ];
      const possible = old.every(({ field, where, join, ...comparison }) => {
        if (field !== "direction" && field !== "conversationStatus") {
          filters.push({ field, ...comparison, ...(join && { join }) });
          return true;
        }
        const choice =
          field === "direction" ? eventDirection(trigger)! : previous;
        const hit = matchesValue(choice.toLowerCase(), {
          field: "labels",
          ...comparison,
        });
        if (!hit) return negated(join);
        if (!where) return !negated(join);
        filters.push({ ...where, ...(join && { join }) });
        return true;
      });
      if (possible) result.push({ trigger, filters });
    }
  }
  return result;
}

export function upgradeMailLabels(rule: Workflow, rules: Workflow[]): Workflow {
  const oldAction = rule.actions.some((action) => "threadStatus" in action);
  if (!oldAction && !rule.trigger.startsWith("mail.")) return rule;
  const raw = JSON.stringify(rule);
  const tokens = raw.includes("{conversationStatus}");
  const oldTrigger =
    raw.includes('"trigger":"mail.status"') ||
    raw.includes('"field":"conversationStatus"') ||
    rule.orTriggers?.some((t) => (t as string) === "mail.status");
  if (!tokens && !oldTrigger && !oldAction) return rule;
  const next: Workflow = tokens
    ? JSON.parse(raw.replaceAll("{conversationStatus}", "{labels}"))
    : { ...rule };
  if (oldAction)
    next.actions = (next.actions as OldAction[]).map(
      ({ threadStatus: _, ...action }) => action,
    );
  if (oldTrigger) {
    const names = labelNames(rules, rule.mailboxId);
    const migrated = visibleGroups(next).flatMap((group) =>
      convertGroup(group, names),
    );
    const unconditional = new Set(
      migrated.filter((g) => !g.filters.length).map((g) => g.trigger),
    );
    const unique = new Map<string, TriggerGroup>();
    for (const g of migrated) {
      if (!g.filters.length || !unconditional.has(g.trigger))
        unique.set(JSON.stringify(g), g);
    }
    const groups = [...unique.values()];
    // A legacy expression can be impossible, for example FYI AND To Reply.
    // Preserve the original comparisons for review, without activating a
    // previously unreachable action on messages with several labels.
    if (!groups.length) {
      next.enabled = false;
      for (const old of visibleGroups(next)) {
        const filters: TriggerFilter[] = [];
        let trigger: TriggerGroup["trigger"] = "mail.received";
        for (const { field, where, ...f } of old.filters as OldFilter[]) {
          if (field === "direction") {
            if ((f.value === "Outgoing") !== negated(f.join))
              trigger = "mail.sent";
          } else if (field === "conversationStatus") {
            filters.push({
              ...f,
              field: "labels",
              value: names.get(f.value) ?? f.value,
            });
          } else filters.push({ field, ...f });
          if (where) filters.push({ ...where, join: f.join });
        }
        groups.push({ trigger, filters });
      }
    }
    const { trigger, filters, orTriggers } = storeGroups(
      groups,
      next.mailboxId,
    );
    const { orTriggers: _previous, ...rest } = next;
    return { ...rest, trigger, filters, ...(orTriggers && { orTriggers }) };
  }
  return next;
}
