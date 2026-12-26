"use client";
import { Bolt, Keyboard, Trash2 } from "lucide-react";
import { Fragment, useId, useRef, useState } from "react";
import { cn } from "@/utils";
import { useAccounts } from "@/hooks/useAccounts";
import { RuleSectionCard } from "../assistant/RuleSectionCard";
import type { TriggerChoice } from "@/utils/automation/rule-help";
import { field } from "./RuleDestination";
import { InboxScopePicker, TriggerPicker } from "./RulePicker";
import { RuleHelp } from "@/components/RuleHelp";
import { RuleCooldown } from "./RuleCooldown";
import { RuleOptions } from "./RuleOptions";
import { describeCooldown } from "@/utils/automation/cooldown";
import { orHelp } from "@/utils/automation/rule-help";
import { Button } from "@/components/ui/button";
import {
  triggerExpression,
  maxFilters,
  negated,
  type TriggerGroup,
} from "@/utils/automation/trigger-logic";
import { newTriggerGroup, retargetGroup } from "@/utils/automation/rule-editor";
import {
  isMailEvent,
  visibleGroups,
  scopedTrigger,
  storeGroups,
} from "@/utils/automation/mail-triggers";
import { RuleComparison, ConditionJoin, AddConditions } from "./RuleFilters";
import {
  conditionRows,
  finishConditions,
  conditionGroup,
  type ConditionRow,
} from "@/utils/automation/condition-rows";
import {
  triggerKeys,
  describeConditions,
  supportsFilter,
  canCombineEvents,
  type Trigger,
  triggerDomain,
  type Domain,
  type Workflow,
} from "@/utils/automation/workspace";
import {
  boundTrigger,
  hotkeyTrigger,
  textTrigger,
  takesArgument,
  hotkeyFromEvent,
} from "@/utils/automation/activation";

type EditableTrigger = {
  draft: Workflow;
  mailboxId?: string;
  change: (next: Partial<Workflow>) => void;
};
export function InboxScope({ draft, mailboxId, change }: EditableTrigger) {
  const groups = visibleGroups(draft);
  const email = isMailEvent(groups[0].trigger);
  const { data } = useAccounts(email && !!mailboxId);
  if (!email) return null;
  const scopedOnly = groups.some(
    (g) =>
      g.trigger === "mail.inbox" ||
      g.filters.some((f) => !supportsFilter(g.trigger, f.field)),
  );
  return (
    <InboxScopePicker
      value={draft.mailboxId}
      current={mailboxId}
      accounts={data?.emailAccounts}
      change={(id) => change(storeGroups(groups, id))}
      reason={
        !mailboxId && !draft.mailboxId
          ? "This automation checks all connected inboxes."
          : undefined
      }
      restrictAll={
        scopedOnly
          ? "Thread and processing stage conditions apply to one inbox. Remove those conditions to select all inboxes."
          : undefined
      }
    />
  );
}

export function RuleTrigger({
  domain,
  value,
  optionsOnly,
  offerMailbox,
  workflow,
  onChange,
  children,
}: {
  domain: Domain;
  value: TriggerChoice;
  optionsOnly?: boolean;
  offerMailbox?: boolean;
  workflow?: EditableTrigger;
  onChange: (trigger: TriggerChoice) => void;
  children?: React.ReactNode;
}) {
  const options: TriggerChoice[] = [
    ...(offerMailbox ? (["inbox", "thread"] as const) : []),
    ...(!optionsOnly
      ? triggerKeys.filter(
          (t) => triggerDomain(t) === domain && t !== "mail.inbox",
        )
      : []),
  ];
  return (
    <RuleSectionCard
      icon={Bolt}
      title="Trigger"
      color="blue"
      trailing={workflow && <InboxScope {...workflow} />}
    >
      {workflow ? (
        <TriggerGroups
          {...workflow}
          options={options}
          onChange={onChange}
          label="Trigger"
        >
          {children}
        </TriggerGroups>
      ) : (
        <>
          <TriggerPicker<TriggerChoice>
            label="Trigger"
            value={value}
            options={options}
            onChange={onChange}
          />
          {children}
        </>
      )}
    </RuleSectionCard>
  );
}

function triggerSummary(draft: Workflow, alternatives: number) {
  return [
    draft.cooldownMs && `${describeCooldown(draft.cooldownMs)} cooldown`,
    textTrigger(draft.trigger) &&
      (takesArgument(draft) ? "Allows additional text" : "Exact text only"),
    alternatives > 1 && `${alternatives} alternatives`,
    describeConditions(finishConditions(draft)),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function TriggerGroups<T extends TriggerChoice>({
  draft,
  change,
  options,
  label,
  onChange,
  children,
}: {
  draft: Workflow & { trigger: T };
  change: (patch: Partial<Workflow>) => void;
  options: T[];
  label: string;
  onChange: (trigger: T) => void;
  children?: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const comparisons = useId();
  const container = useRef<HTMLDivElement>(null);
  const lastBox = useRef<HTMLFieldSetElement>(null);
  const groups = visibleGroups(draft);
  const primary = groups[0].trigger;
  const detailed = expanded && primary !== "agents.run";
  function toggleOptions() {
    if (detailed) {
      const missing = container.current?.querySelector<
        HTMLInputElement | HTMLSelectElement
      >(`[data-rule-comparison="${comparisons}"] :invalid`);
      if (missing) {
        missing.focus();
        missing.reportValidity();
        return;
      }
    }
    setExpanded(!expanded);
  }
  const scoped = !!draft.mailboxId;
  const multiple = groups.length > 1;
  const compatible = triggerKeys.filter(
    (t) =>
      t === primary || (t !== "mail.inbox" && canCombineEvents(primary, t)),
  );
  const shared = compatible.length === 1;
  const update = (next: TriggerGroup[]) =>
    change(
      isMailEvent(primary) || primary === "mail.inbox"
        ? storeGroups(next, draft.mailboxId)
        : triggerExpression(next),
    );
  const last = groups[groups.length - 1];
  const count = groups.filter((g) => g.trigger === last.trigger).length;
  const help = shared
    ? "Start another group of conditions for this event. A match in any group runs the same prompt and actions."
    : orHelp;
  function addAlternative() {
    update([...groups, newTriggerGroup(last)]);
    requestAnimationFrame(() => {
      const box = lastBox.current;
      box?.scrollIntoView?.({ block: "nearest" });
      box
        ?.querySelector<HTMLElement>(
          '[role="combobox"],button:not([aria-label])',
        )
        ?.focus({ preventScroll: true });
    });
  }
  return (
    <div ref={container} className="space-y-2 min-w-0">
      {(detailed ? groups : groups.slice(0, 1)).map((group, index) => {
        const rows = conditionRows(group);
        const replace = (next: ConditionRow[]) =>
          set(conditionGroup(next, group.includePast));
        const removeGroup = () => update(groups.filter((_, i) => i !== index));
        const set = (next: TriggerGroup) =>
          update(groups.map((g, i) => (i === index ? next : g)));
        function addCondition(
          join: "and" | "andNot",
          box: HTMLFieldSetElement | null,
        ) {
          const last = rows[rows.length - 1];
          replace([...rows, { trigger: last.trigger, join }]);
          requestAnimationFrame(() => {
            const row = box?.querySelector<HTMLElement>(
              `[data-condition-index="${rows.length}"]`,
            );
            row?.scrollIntoView?.({ block: "nearest" });
            row
              ?.querySelector<HTMLElement>(
                '[role="combobox"][aria-label="Trigger"]',
              )
              ?.focus({ preventScroll: true });
          });
        }
        return (
          <Fragment key={index}>
            {index > 0 && (
              <div className="flex items-center gap-3 text-xs font-semibold text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <RuleHelp label="OR" detail={help} />
                <span className="h-px flex-1 bg-border" />
              </div>
            )}
            <fieldset
              ref={index === groups.length - 1 ? lastBox : undefined}
              aria-label={`Trigger group ${index + 1}`}
              className="min-w-0 space-y-2 border-0 p-0"
            >
              {(detailed ? rows : rows.slice(0, 1)).map((row, i) => {
                const first = !i;
                const main = first && index === 0;
                const others = rows.filter((_, n) => i !== n);
                const patch = (next: ConditionRow) =>
                  replace(rows.map((r, n) => (i === n ? next : r)));
                const joinSelector = detailed &&
                  (!first || negated(row.join)) && (
                    <ConditionJoin
                      join={row.join}
                      change={(join) => patch({ ...row, join })}
                    />
                  );
                const single = rows.length === 1;
                // All conditions in an AND group describe one event.
                const unrestricted = first && (!multiple || (shared && !index));
                const choiceLabel = i
                  ? "Trigger"
                  : index
                    ? "Alternative trigger"
                    : label;
                const scopedSource = scopedTrigger(row.trigger, scoped);
                const removeRow = () => replace(others);
                const removable =
                  detailed && (!single || multiple || !!row.comparison);
                const removeLabel = single
                  ? multiple
                    ? `Remove trigger group ${index + 1}`
                    : "Clear comparison"
                  : `Remove condition ${i + 1}`;
                return (
                  <div
                    role="group"
                    aria-label={`Condition ${i + 1}`}
                    data-condition-index={i}
                    key={i}
                    className="min-w-0 space-y-2 [&:not(:first-child)]:border-t [&:not(:first-child)]:border-border [&:not(:first-child)]:pt-2.5"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {!main && joinSelector}
                      <div
                        className={cn(
                          "min-w-0 flex-1 pr-1",
                          !main && joinSelector && "max-sm:basis-full",
                        )}
                      >
                        {unrestricted ? (
                          <TriggerPicker<T>
                            label={choiceLabel}
                            value={
                              options.find((t) => t === row.trigger) ??
                              draft.trigger
                            }
                            options={options}
                            onChange={(next) => {
                              if (isMailEvent(row.trigger) && isMailEvent(next))
                                set(retargetGroup(group, next, scoped));
                              else onChange(next);
                            }}
                          />
                        ) : (
                          <TriggerPicker<Trigger>
                            label={choiceLabel}
                            value={row.trigger}
                            options={compatible}
                            unavailable={(candidate) =>
                              first || candidate === group.trigger
                                ? undefined
                                : "These events can’t apply to the same item at the same time. Use OR to start another group."
                            }
                            onChange={(next) =>
                              set(retargetGroup(group, next, scoped))
                            }
                          />
                        )}
                      </div>
                    </div>
                    {main && children}
                    {main && (
                      <RuleOptions
                        section={
                          label === "Trigger" ? "Trigger" : "Timer trigger"
                        }
                        summary={
                          expanded ? "" : triggerSummary(draft, groups.length)
                        }
                        expanded={expanded}
                        onToggle={toggleOptions}
                      />
                    )}
                    {main && expanded && (
                      <RuleCooldown
                        value={draft.cooldownMs}
                        onChange={(cooldownMs) => change({ cooldownMs })}
                      />
                    )}
                    {detailed && main && textTrigger(draft.trigger) && (
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={takesArgument(draft)}
                          onChange={(event) =>
                            change({ arguments: event.target.checked })
                          }
                        />
                        Allow additional text after a space
                      </label>
                    )}
                    {detailed && first && row.trigger === "tasks.scheduled" && (
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={!!group.includePast}
                          onChange={(event) =>
                            set({ ...group, includePast: event.target.checked })
                          }
                        />
                        Include deadlines already past
                      </label>
                    )}
                    {detailed && (
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        {main && joinSelector && (
                          <div className="max-sm:basis-full">
                            {joinSelector}
                          </div>
                        )}
                        <RuleComparison
                          groupId={comparisons}
                          row={row}
                          source={scopedSource}
                          onChange={patch}
                        />
                        {removable && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="iconSm"
                            className="ml-auto shrink-0"
                            aria-label={removeLabel}
                            title={removeLabel}
                            onClick={() => {
                              if (!single) removeRow();
                              else if (multiple) removeGroup();
                              else patch({ trigger: row.trigger });
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {detailed && (
                <AddConditions
                  onAdd={rows.length < maxFilters ? addCondition : undefined}
                  alternative={
                    group === last && count < maxFilters
                      ? { detail: help, add: addAlternative }
                      : undefined
                  }
                />
              )}
            </fieldset>
          </Fragment>
        );
      })}
    </div>
  );
}

export function BindingFields({
  draft,
  change,
  conflict,
}: {
  draft: Workflow;
  change: (changes: Partial<Workflow>) => void;
  conflict: string;
}) {
  const [recording, setRecording] = useState("");
  const hotkey = hotkeyTrigger(draft.trigger);
  if (!boundTrigger(draft.trigger)) return null;
  return (
    <div className="space-y-2">
      {hotkey ? (
        <div className="flex items-center gap-2">
          <Keyboard className="size-4 shrink-0 text-muted-foreground" />
          <input
            readOnly
            data-rule-recorder=""
            aria-label="Record hotkey"
            className={`${field} font-mono`}
            placeholder="Press a shortcut"
            value={recording || draft.command || ""}
            onBlur={() => setRecording("")}
            onKeyUp={() => setRecording("")}
            onKeyDown={(e) => {
              if (e.key === "Tab" || e.key === "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              if (e.repeat) return;
              const next = hotkeyFromEvent(e.nativeEvent);
              if (
                !next &&
                ["Control", "Alt", "Shift", "Meta"].includes(e.key)
              ) {
                setRecording(
                  `${[
                    e.ctrlKey && "Ctrl",
                    e.altKey && "Alt",
                    e.shiftKey && "Shift",
                    e.metaKey && "Meta",
                  ]
                    .filter(Boolean)
                    .join("+")}+`,
                );
                return;
              }
              setRecording("");
              change({ command: next });
            }}
          />
        </div>
      ) : (
        <input
          aria-label="Text trigger"
          className={`${field} font-mono`}
          value={draft.command ?? ""}
          maxLength={100}
          placeholder="A word, phrase or symbol"
          onChange={(e) => change({ command: e.target.value })}
          required
        />
      )}
      {conflict && (
        <p className="text-sm text-destructive dark:text-rose-400" role="alert">
          {conflict}
        </p>
      )}
      {!hotkey && (
        <p className="text-xs text-muted-foreground">
          Type it and press Enter, or open the automation launcher with Ctrl+;.
        </p>
      )}
    </div>
  );
}
