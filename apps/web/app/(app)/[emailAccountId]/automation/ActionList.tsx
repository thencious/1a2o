"use client";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { Domain, RuleAction } from "@/utils/automation/workspace";
import { blankAction } from "@/utils/automation/examples";
import { RuleStep } from "../assistant/RuleStep";
import { ActionFields } from "./ActionFields";
import { ActionPicker } from "./ActionPicker";

type Props = {
  source: Domain;
  actions: RuleAction[];
  promptAbove?: boolean;
  instruction?: () => void;
  label?: { active: boolean; field: ReactNode };
  onChange: (actions: RuleAction[], withLabel: boolean) => void;
};
export function ActionList({
  source,
  actions,
  promptAbove,
  instruction,
  label,
  onChange,
}: Props) {
  const withLabel = label?.active ?? false;
  const length = actions.length + Number(withLabel);
  const labelKind =
    source === "messages" ? "messages.label" : "calendars.label";
  return (
    <div className="space-y-4">
      {label?.active && (
        <RuleStep
          leftContent={
            <ActionPicker
              source={source}
              value={labelKind}
              onChange={(action) => onChange([action, ...actions], false)}
            />
          }
          rightContent={label.field}
          onRemove={actions.length ? () => onChange(actions, false) : undefined}
        />
      )}
      {actions.map((action, index) => {
        const change = (next: RuleAction) =>
          onChange(
            actions.map((a, i) => (i === index ? next : a)),
            withLabel,
          );
        const without = () => actions.filter((_, i) => i !== index);
        return (
          <RuleStep
            key={index}
            leftContent={
              <ActionPicker
                source={source}
                value={action.kind}
                onChange={(next) => {
                  if (label && !label.active && next.kind === labelKind)
                    onChange(without(), true);
                  else if (
                    instruction &&
                    actions.length === 1 &&
                    next.kind === "tasks.instruction"
                  )
                    instruction();
                  else change(next);
                }}
              />
            }
            rightContent={
              <ActionFields
                promptAbove={promptAbove}
                source={source}
                action={action}
                onChange={change}
              />
            }
            onRemove={
              length > 1 ? () => onChange(without(), withLabel) : undefined
            }
          />
        );
      })}
      {length < 8 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          Icon={Plus}
          onClick={() => onChange([...actions, blankAction(source)], withLabel)}
        >
          Add Action
        </Button>
      )}
    </div>
  );
}
