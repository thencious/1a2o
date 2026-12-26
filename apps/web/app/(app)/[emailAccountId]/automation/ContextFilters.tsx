"use client";
import { useId } from "react";
import { X } from "lucide-react";
import {
  type Domain,
  domainNames,
  supportsContextFilter,
} from "@/utils/automation/workspace";
import type { templateFields } from "@/utils/automation/operation-input";
import {
  filterGroups,
  joinFor,
  keepFilters,
  maxFilters,
  negated,
  type FilterJoin,
  type TriggerFilter,
} from "@/utils/automation/trigger-logic";
import { AddConditions, ComparisonFields, ConditionJoin } from "./RuleFilters";

const triggerValues = {
  sender: "Sender name",
  email: "Email address",
  title: "Title or subject",
  argument: "Text after the trigger",
  selection: "Selected text",
  account: "Account",
  network: "App or provider",
} satisfies Partial<Record<(typeof templateFields)[number], string>>;
export function emptyFilter(join?: FilterJoin): TriggerFilter {
  return { field: "any", operator: "contains", value: "", join };
}

export function ContextFilters({
  tab,
  filters,
  change,
}: {
  tab: Domain;
  filters: TriggerFilter[];
  change: (filters: TriggerFilter[]) => void;
}) {
  const room = filters.length < maxFilters + 1;
  const groups = filterGroups(filters);
  const suggestions = useId();
  return (
    <div className="min-w-0 space-y-2">
      <datalist id={suggestions}>
        {Object.entries(triggerValues).map(([value, label]) => (
          <option key={value} value={`{${value}}`} label={label} />
        ))}
      </datalist>
      {groups.map((group, g) => {
        const start = filters.indexOf(group[0]);
        const end = start + group.length;
        const insert = (join: FilterJoin) =>
          change([
            ...filters.slice(0, end),
            emptyFilter(join),
            ...filters.slice(end),
          ]);
        return (
          <div key={start} className="min-w-0 space-y-1.5">
            {g > 0 && (
              <span className="text-xs font-medium text-muted-foreground">
                OR
              </span>
            )}
            <div className="min-w-0 space-y-2 rounded-lg border border-border/70 p-2">
              {group.map((filter, i) => {
                const index = start + i;
                const update = (next: TriggerFilter) =>
                  change(filters.map((f, n) => (n === index ? next : f)));
                return (
                  <div
                    key={index}
                    className="flex min-w-0 items-center gap-1.5"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center">
                      {(i > 0 || negated(filter.join)) && (
                        <ConditionJoin
                          join={filter.join}
                          change={(join) =>
                            update({
                              ...filter,
                              join: joinFor(g > 0 && i === 0, negated(join)),
                            })
                          }
                        />
                      )}
                      <div className="min-w-0 flex-1 sm:basis-80">
                        <ComparisonFields
                          suggestions={suggestions}
                          filter={filter}
                          source={tab}
                          supports={(key) => supportsContextFilter(tab, key)}
                          change={update}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${domainNames[tab]} filter ${index + 1}`}
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={() =>
                        change(keepFilters(filters, (_, n) => n !== index))
                      }
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                );
              })}
              {room && (
                <AddConditions
                  onAdd={insert}
                  alternative={
                    g === groups.length - 1
                      ? {
                          detail:
                            "Match another group of filters from the same tab.",
                          add: () => insert("or"),
                        }
                      : undefined
                  }
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
