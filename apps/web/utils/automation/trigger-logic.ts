import type { Workflow, RuleEvent, Trigger } from "./workspace";

export const filterJoins = ["and", "or", "andNot", "orNot"] as const;
export type FilterJoin = (typeof filterJoins)[number];
export const maxFilters = 16;
export type TriggerFilter = Workflow["filters"][number];

export function alternative(join?: FilterJoin) {
  return join === "or" || join === "orNot";
}
export function negated(join?: FilterJoin) {
  return join === "andNot" || join === "orNot";
}

export function joinFor(or: boolean, not: boolean): FilterJoin {
  return or ? (not ? "orNot" : "or") : not ? "andNot" : "and";
}

// The editor, summaries and matcher all use the same grouping. OR starts
// a new alternative. AND and AND NOT must hold within their alternative.
export function filterGroups(filters: TriggerFilter[]) {
  const groups: TriggerFilter[][] = [];
  for (const filter of filters) {
    if (!groups.length || alternative(filter.join)) groups.push([]);
    groups[groups.length - 1].push(filter);
  }
  return groups;
}

export function keepFilters(
  filters: TriggerFilter[],
  keep: (filter: TriggerFilter, index: number) => boolean,
) {
  let index = 0;
  const result: TriggerFilter[] = [];
  for (const group of filterGroups(filters)) {
    const kept = group.filter((f) => keep(f, index++));
    if (!kept.length) continue;
    const [first, ...others] = kept;
    // Promote the next surviving condition without changing its sign or
    // attaching it to the previous alternative.
    result.push(
      alternative(first.join) === !!result.length
        ? first
        : { ...first, join: joinFor(!!result.length, negated(first.join)) },
      ...others,
    );
  }
  return result;
}

export function testFilters(
  rule: Workflow,
  trigger: Trigger,
  item: Partial<RuleEvent>,
  pending?: (field: TriggerFilter["field"]) => boolean,
  now = Date.now(),
) {
  const past =
    trigger === "tasks.scheduled" && Date.parse(item.start ?? "") < now;
  return triggerGroups(rule).some(
    (group) =>
      group.trigger === trigger &&
      (!past || !!group.includePast) &&
      matchesConditionGroup(group.filters, item, { pending, ruleId: rule.id }),
  );
}

export type FilterValues = Partial<
  Record<TriggerFilter["field"], readonly string[]>
>;
export function matchesConditionGroup(
  filters: TriggerFilter[],
  item: Partial<RuleEvent>,
  {
    pending,
    ruleId,
    values,
  }: {
    pending?: (field: TriggerFilter["field"]) => boolean;
    ruleId?: string;
    values?: FilterValues;
  } = {},
) {
  return filters.every((filter) => {
    const result = testValue(filter);
    // Missing metadata is evidence for neither sign.
    return (
      result === "pending" ||
      (result !== "missing" && result !== negated(filter.join))
    );
  });

  function testValue(filter: TriggerFilter) {
    const { field } = filter;
    if (pending?.(field)) return "pending" as const;
    const candidates =
      values?.[field] ?? (field === "labels" ? item.labels : undefined);
    if (field === "labels" || candidates) {
      if (!candidates || (!candidates.length && field !== "labels"))
        return "missing" as const;
      const value = normalize(filter.value);
      const test = (label: string) =>
        compare(normalize(label), filter.operator, value);
      return filter.operator === "excludes"
        ? candidates.every(test)
        : candidates.some(test);
    }
    const haystack = normalize(
      field === "any"
        ? [item.title, item.text].join("\n")
        : field === "thread" && ruleId && item.continuingRules?.includes(ruleId)
          ? "New or continuing"
          : (item[field] ?? ""),
    );
    if (!haystack && field !== "any" && field !== "title" && field !== "text")
      return "missing" as const;
    return compare(haystack, filter.operator, normalize(filter.value));
  }
}

export function matchesValue(haystack: string, filter: TriggerFilter) {
  return (
    compare(haystack, filter.operator, normalize(filter.value)) !==
    negated(filter.join)
  );
}

function compare(
  haystack: string,
  operator: TriggerFilter["operator"],
  needle: string,
) {
  switch (operator) {
    case "equals":
      return haystack === needle;
    case "starts":
      return haystack.startsWith(needle);
    case "ends":
      return haystack.endsWith(needle);
    case "excludes":
      return !haystack.includes(needle);
    case "contains":
      return haystack.includes(needle);
  }
}
function normalize(value: string) {
  return value.normalize("NFKC").trim().toLowerCase();
}

type Sources = Pick<Workflow, "trigger" | "orTriggers">;
export type TriggerGroup = Pick<
  Workflow,
  "trigger" | "filters" | "includePast"
>;

// Only older rules share one filter expression across several events, or
// start a new group with a join on a filter. Expand once at the boundary so
// the editor, summaries and runtime all operate on the same OR of events.
export function triggerGroups(rule: Sources & TriggerGroup): TriggerGroup[] {
  const groups: TriggerGroup[] = [];
  function add({ trigger, filters, includePast }: TriggerGroup) {
    const scope =
      trigger === "tasks.scheduled" && includePast ? { includePast: true } : {};
    if (!filters.some((f) => alternative(f.join))) {
      groups.push({ trigger, filters, ...scope });
      return;
    }
    for (const [first, ...rest] of filterGroups(filters)) {
      const head = alternative(first.join)
        ? { ...first, join: joinFor(false, negated(first.join)) }
        : first;
      groups.push({ trigger, filters: [head, ...rest], ...scope });
    }
  }
  add(rule);
  for (const other of rule.orTriggers ?? [])
    add(
      typeof other === "string"
        ? {
            trigger: other,
            filters: rule.filters,
            includePast: rule.includePast,
          }
        : other,
    );
  return groups;
}
export function triggerExpression([first, ...others]: TriggerGroup[]) {
  return {
    trigger: first.trigger,
    filters: first.filters,
    includePast: first.includePast,
    orTriggers: others.length ? others : undefined,
  };
}

function eventOf(group: Trigger | TriggerGroup) {
  return typeof group === "string" ? group : group.trigger;
}

export function triggersFor(rule: Sources) {
  if (!rule.orTriggers) return [rule.trigger];
  return [...new Set([rule.trigger, ...rule.orTriggers.map(eventOf)])];
}
export function listensFor(rule: Sources, trigger: Trigger) {
  return (
    rule.trigger === trigger ||
    !!rule.orTriggers?.some((t) => eventOf(t) === trigger)
  );
}
export function syncTrigger(domain: "messages" | "calendars") {
  return domain === "messages" ? "messages.received" : "calendars.synced";
}
export function isSyncTrigger(trigger: Trigger) {
  return trigger === "messages.received" || trigger === "calendars.synced";
}
export function listensForSync(rule: Sources) {
  return triggersFor(rule).some(isSyncTrigger);
}
export function hasFilters(rule: Sources & TriggerGroup, trigger?: Trigger) {
  return triggerGroups(rule).some(
    (g) => (!trigger || g.trigger === trigger) && g.filters.length > 0,
  );
}
