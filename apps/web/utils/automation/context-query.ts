import { fieldText, resolveField, templatePattern } from "./operation-input";
import {
  filterGroups,
  negated,
  matchesConditionGroup,
  type FilterValues,
  type TriggerFilter,
} from "./trigger-logic";
import type { ContextTab, LinkedTab, RuleEvent } from "./workspace";
import { SafeError } from "@/utils/error";

// Substitute only comparison values. A sender's name cannot select a different
// mailbox, change a join, add a provider query, or expand another variable.
export function contextForTrigger(
  tabs: ContextTab[],
  event: RuleEvent,
): ContextTab[] {
  return tabs.map((tab) => {
    if (typeof tab === "string" || !tab.filters?.length) return tab;
    return {
      ...tab,
      filters: tab.filters.map((filter) => {
        let missing = false;
        const value = filter.value.replace(
          templatePattern,
          (_, key: string) => {
            const part = fieldText(resolveField(key, event));
            if (!part.trim()) missing = true;
            return part;
          },
        );
        return { ...filter, value: missing ? "" : value };
      }),
    };
  });
}

type FilterItem = Pick<
  Partial<RuleEvent>,
  Exclude<TriggerFilter["field"], "any">
>;
export function contextQuery(link: LinkedTab) {
  // A missing variable invalidates its entire group, including a negative
  // comparison. It can never become a test for an empty substring.
  const groups = filterGroups(link.filters ?? []).filter((group) =>
    group.every((f) => f.value.trim()),
  );
  const unfiltered = !link.filters?.length;
  function matches(
    item: FilterItem,
    values?: FilterValues,
    pending?: (field: TriggerFilter["field"]) => boolean,
  ) {
    return (
      unfiltered ||
      groups.some((filters) =>
        matchesConditionGroup(filters, item, { values, pending }),
      )
    );
  }
  return {
    limit: link.limit,
    mailboxId: link.mailboxId,
    calendarDays: link.calendarDays,
    empty: !unfiltered && !groups.length,
    filtered: !unfiltered,
    // A provider may narrow the search only if every possible branch
    // requires the very same positive equality. Recheck all results locally.
    requiredValue(field: TriggerFilter["field"]) {
      const values = groups.map(
        (group) =>
          group.find(
            (f) =>
              f.field === field && f.operator === "equals" && !negated(f.join),
          )?.value,
      );
      return values.length && values.every((v) => v === values[0])
        ? values[0]
        : undefined;
    },
    uses: (field: TriggerFilter["field"]) =>
      groups.some((g) => g.some((f) => f.field === field)),
    matches,
    // Skip a provider, conversation, or document only when the known fields
    // already rule out every OR group. Always check the final item again.
    possible: (known: FilterItem, values?: FilterValues) =>
      matches(
        known,
        values,
        (field) =>
          !Object.hasOwn(known, field) && !Object.hasOwn(values ?? {}, field),
      ),
  };
}
export type ContextQuery = ReturnType<typeof contextQuery>;

// Keep one newest-first window across independent pages, chats and inboxes.
export function recentWindow<T>(limit: number) {
  const seen = new Set<string>();
  const rows: { at: number; data: T }[] = [];
  return {
    add(key: string, at: number, data: T) {
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ at: Number.isFinite(at) ? at : 0, data });
    },
    cutoff() {
      if (rows.length < limit) return;
      rows.sort((a, b) => b.at - a.at);
      rows.length = limit;
      return rows[limit - 1]?.at;
    },
    items() {
      return rows
        .sort((a, b) => b.at - a.at)
        .slice(0, limit)
        .map((r) => r.data);
    },
  };
}

// Never quietly turn a failed or stalled provider page into a partial result.
export function pageCursor(name: string) {
  const seen = new Set<string>();
  return (cursor: string | null | undefined) => {
    if (!cursor || seen.has(cursor))
      throw new SafeError(
        `${name} context could not load the next page. Try again.`,
      );
    seen.add(cursor);
    return cursor;
  };
}
