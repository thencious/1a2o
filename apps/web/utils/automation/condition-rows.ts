import type { Trigger, Workflow } from "./workspace";
import {
  negated,
  triggerGroups,
  triggerExpression,
  type TriggerGroup,
  type TriggerFilter,
} from "./trigger-logic";

type Comparison = Omit<TriggerFilter, "join">;
export type ConditionRow = {
  trigger: Trigger;
  join?: TriggerFilter["join"];
  comparison?: Comparison;
};

const empty: Comparison = { field: "any", operator: "contains", value: "" };
export function conditionRows(group: TriggerGroup): ConditionRow[] {
  if (!group.filters.length) return [{ trigger: group.trigger }];
  return group.filters.map(({ join, ...comparison }) => ({
    trigger: group.trigger,
    join,
    comparison,
  }));
}

export function conditionGroup(
  rows: ConditionRow[],
  includePast?: boolean,
): TriggerGroup {
  const trigger = rows[0].trigger;
  const filters = rows.flatMap(({ comparison, join }): TriggerFilter[] =>
    rows.length === 1 && !comparison && !negated(join)
      ? []
      : [{ ...(comparison ?? empty), ...(join && { join }) }],
  );
  return {
    trigger,
    filters,
    ...(includePast && trigger === "tasks.scheduled" && { includePast }),
  };
}

function emptyComparison(value?: Comparison) {
  return (
    !value ||
    (value.field === "any" &&
      value.operator === "contains" &&
      !value.value.trim())
  );
}

// A blank optional comparison means the bare event. It lives only in the
// editor and must not be saved as an empty-string match or affect priority.
export function finishConditions<T extends Workflow>(rule: T): T {
  const groups = triggerGroups(rule);
  let changed = false;
  for (const g of groups) {
    const filtered: TriggerFilter[] = [];
    for (const f of g.filters) {
      if (emptyComparison(f) && !negated(f.join)) {
        changed = true;
        continue;
      }
      filtered.push(f);
    }
    g.filters = filtered;
  }
  return changed ? { ...rule, ...triggerExpression(groups) } : rule;
}
