"use client";

import { useId, useState } from "react";
import { RuleHelp } from "@/components/RuleHelp";
import { SuggestionInput } from "@/components/SuggestionInput";
import { useRuleGroups } from "@/hooks/useWorkflows";
import {
  allLabels,
  cleanGroupName,
  groupNameLimit,
} from "@/utils/automation/rule-priority";
import {
  labelGroupNames,
  labelChoice,
  labelFields,
  labelKey,
} from "@/utils/automation/rule-labels";
import type { RuleAction, Workflow } from "@/utils/automation/workspace";
import { field } from "./RuleDestination";

export function RuleGroupPicker({
  draft,
  action,
  rules,
  inferred,
  change,
}: {
  draft: Workflow;
  action: RuleAction;
  rules: Workflow[];
  inferred: boolean;
  change: (next: RuleAction) => void;
}) {
  const id = useId();
  const [started, setStarted] = useState(false);
  const { data: shared } = useRuleGroups(started);
  const { name, exclusive } = labelChoice(inferred ? draft : {}, action);
  // Offer only real groups. Include sibling actions so a newly typed group
  // can be reused before this rule is saved. Never suggest a partial edit.
  const names = new Map<string, string>();
  for (const group of [
    allLabels,
    ...rules.flatMap(labelGroupNames),
    ...(shared ?? []),
    ...labelGroupNames({
      ...draft,
      actions: draft.actions.filter((a) => a !== action),
    }),
  ]) {
    const value = cleanGroupName(group);
    if (value && !names.has(labelKey(value))) names.set(labelKey(value), value);
  }
  const all = cleanGroupName(name) === allLabels;
  function update(value: string, checked: boolean) {
    change({ ...action, ...labelFields(value, checked) });
  }
  return (
    <div className="min-w-0 space-y-1 text-sm font-medium">
      <div className="flex h-5 items-center">
        <RuleHelp
          label="Label group"
          detail="Pick a group or type a new name. Labels can share a group without being exclusive. All covers every label on this item."
        >
          <label htmlFor={id}>Label group</label>
        </RuleHelp>
      </div>
      <SuggestionInput
        id={id}
        aria-label="Label group"
        className={`${field} pr-9`}
        options={[...names.values()].map((id) => ({ id }))}
        createOption={cleanGroupName}
        onFocus={(e) => {
          setStarted(true);
          if (all) e.currentTarget.select();
        }}
        placeholder={exclusive ? "Choose or create a group" : allLabels}
        required={exclusive}
        maxLength={groupNameLimit}
        value={name}
        onValueChange={(value) => update(value, exclusive)}
      />
      <RuleHelp
        label="Exclusive within group"
        className="pt-1 text-xs font-normal text-muted-foreground"
        detail={
          all
            ? "Keep only this label on this thread, chat or event. It replaces every other label, including labels added manually. Inbox, Sent and Unread stay unchanged. The first matching automation marked exclusive in All wins."
            : "Keep only this label in the selected group. The first matching exclusive label wins. Labels outside this group stay. Turning this off keeps the group name."
        }
      >
        <label className="inline-flex min-h-5 cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            className="size-3.5 shrink-0 cursor-pointer accent-foreground dark:[color-scheme:dark]"
            checked={exclusive}
            onChange={(e) => update(name, e.currentTarget.checked)}
          />
          Exclusive within group
        </label>
      </RuleHelp>
    </div>
  );
}
