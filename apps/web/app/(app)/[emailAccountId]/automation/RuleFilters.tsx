"use client";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RuleHelp } from "@/components/RuleHelp";
import {
  filterFields,
  filterOptions,
  supportsFilter,
  operators,
  type Trigger,
  type Domain,
} from "@/utils/automation/workspace";
import { negated, type TriggerFilter } from "@/utils/automation/trigger-logic";
import { field } from "./RuleDestination";
import type { ConditionRow } from "@/utils/automation/condition-rows";
import {
  filterValueLabel,
  filterFieldLabel,
} from "@/utils/automation/mail-triggers";
import { RulePicker } from "./RulePicker";

const logic = {
  and: {
    label: "AND",
    detail:
      "Add a complete condition. The same item must match every condition in this group.",
  },
  andNot: {
    label: "AND NOT",
    detail:
      "Exclude an item only when it matches the entire condition, including its event and comparison. Missing sender or account details cannot pass an exclusion.",
  },
};

const joins = (["and", "andNot"] as const).map((value) => ({
  value,
  ...logic[value],
}));

export function ConditionJoin({
  join,
  change,
}: {
  join: TriggerFilter["join"];
  change: (join: "and" | "andNot") => void;
}) {
  return (
    <RulePicker<keyof typeof logic>
      label="Condition logic"
      value={negated(join) ? "andNot" : "and"}
      options={joins}
      onChange={change}
      className="w-[8.35rem] shrink-0 max-sm:w-[7.5rem] [&_button[role=combobox]]:gap-0.5 [&_button[role=combobox]]:px-2 [&_button[role=combobox]]:text-xs [&_button[role=combobox]]:font-medium"
    />
  );
}

export function AddConditions({
  onAdd,
  alternative,
}: {
  onAdd?: (join: "and" | "andNot", group: HTMLFieldSetElement | null) => void;
  alternative?: { detail: string; add: () => void };
}) {
  if (!onAdd && !alternative) return null;
  const choices = [
    ...(onAdd ? joins : []),
    ...(alternative
      ? [{ value: "or" as const, label: "OR", detail: alternative.detail }]
      : []),
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {choices.map(({ value, label, detail }) => (
        <RuleHelp key={value} label={label} detail={detail} className="gap-0">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="gap-1 px-1.5 text-xs"
            onClick={(e) =>
              value === "or"
                ? alternative?.add()
                : onAdd?.(value, e.currentTarget.closest("fieldset"))
            }
          >
            <Plus aria-hidden="true" className="size-3.5" />
            {label}
          </Button>
        </RuleHelp>
      ))}
    </div>
  );
}

export function RuleComparison({
  groupId,
  row,
  source,
  onChange,
}: {
  groupId: string;
  row: ConditionRow;
  source: Trigger;
  onChange: (row: ConditionRow) => void;
}) {
  const filter =
    row.comparison ??
    ({ field: "any", operator: "contains", value: "" } as const);
  return (
    <ComparisonFields
      groupId={groupId}
      source={row.trigger}
      filter={filter}
      supports={(key) =>
        supportsFilter(source, key) &&
        !(source === "mail.inbox" && key === "direction")
      }
      required={
        negated(row.join) ||
        filter.field !== "any" ||
        filter.operator !== "contains"
      }
      change={(comparison) => onChange({ ...row, comparison })}
    />
  );
}

export function ComparisonFields({
  groupId,
  source,
  filter,
  suggestions,
  supports,
  required = true,
  change,
}: {
  groupId?: string;
  source: Trigger | Domain;
  filter: TriggerFilter;
  suggestions?: string;
  supports: (field: string) => boolean;
  required?: boolean;
  change: (filter: TriggerFilter) => void;
}) {
  const fields = Object.entries(filterFields).filter(
    ([key]) => key === filter.field || supports(key),
  );
  const choices = filterOptions[filter.field];
  const set = (patch: Partial<TriggerFilter>) =>
    change({ ...filter, ...patch });
  return (
    <div
      data-rule-comparison={groupId}
      className="grid min-w-0 flex-1 grid-cols-2 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)]"
    >
      <select
        className={`${field} truncate !pr-7 max-[380px]:!pl-2 max-[380px]:text-xs`}
        aria-label="Filter field"
        value={filter.field}
        onChange={(e) => {
          const field = e.target.value as TriggerFilter["field"];
          const options = filterOptions[field];
          set({
            field,
            ...(field === "labels"
              ? { operator: "equals", value: "" }
              : options
                ? { operator: "equals", value: options[0] }
                : choices
                  ? { value: "" }
                  : {}),
          });
        }}
      >
        {fields.map(([key, label]) => (
          <option key={key} value={key}>
            {filterFieldLabel(source, key, label)}
          </option>
        ))}
      </select>
      <select
        className={`${field} truncate !pr-7 max-[380px]:!pl-2 max-[380px]:text-xs`}
        aria-label="Comparison"
        value={filter.operator}
        onChange={(e) =>
          set({ operator: e.target.value as TriggerFilter["operator"] })
        }
      >
        {Object.entries(operators)
          .filter(
            ([key]) =>
              filter.field !== "direction" ||
              key === "equals" ||
              key === filter.operator,
          )
          .map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
      </select>
      {choices && filter.operator === "equals" ? (
        <select
          className={`${field} truncate !pr-7 max-sm:col-span-2 max-[380px]:!pl-2 max-[380px]:text-xs`}
          aria-label="Filter value"
          required
          value={filter.value}
          onChange={(e) => set({ value: e.target.value })}
        >
          {!choices.includes(filter.value) && (
            <option value={filter.value}>
              {filter.value || "Choose a value"}
            </option>
          )}
          {choices.map((value) => (
            <option key={value} value={value}>
              {source === "messages"
                ? value
                : filterValueLabel(filter.field, value)}
            </option>
          ))}
        </select>
      ) : (
        <input
          className={`${field} max-sm:col-span-2`}
          aria-label="Filter value"
          list={suggestions}
          required={required}
          pattern={required ? String.raw`.*\S.*` : undefined}
          maxLength={500}
          placeholder={
            filter.field === "labels"
              ? "Label name"
              : suggestions
                ? "Value or field"
                : required
                  ? "Value"
                  : "Any value"
          }
          value={filter.value}
          onChange={(e) => set({ value: e.target.value })}
        />
      )}
    </div>
  );
}
