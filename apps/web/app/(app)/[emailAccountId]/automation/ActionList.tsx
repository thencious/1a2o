"use client";
import { Plus } from "lucide-react";
import { RuleHelp } from "@/components/RuleHelp";

import { Button } from "@/components/ui/button";
import {
  maxActions,
  timerTrigger,
  type Domain,
  type Workflow,
  type RuleAction,
} from "@/utils/automation/workspace";
import { blankAction } from "@/utils/automation/examples";
import { RuleStep } from "../assistant/RuleStep";
import { ActionFields } from "./ActionFields";
import type { LabelEditorColors } from "./RuleLabel";
import { isLabelAction } from "@/utils/automation/rule-labels";
import { RuleGroupPicker } from "./RuleGroupPicker";
import { ActionPicker } from "./ActionPicker";

type Props = {
  source: Domain;
  draft: Workflow;
  rules: Workflow[];
  inferred: boolean;
  colors: LabelEditorColors;
  mailboxId?: string;
  onChange: (actions: RuleAction[]) => void;
};
export function ActionList({
  source,
  draft,
  rules,
  inferred,
  colors,
  mailboxId,
  onChange,
}: Props) {
  const { actions } = draft;
  const length = actions.length;
  return (
    <div className="space-y-3">
      {actions.map((action, index) => {
        const change = (next: RuleAction) =>
          onChange(actions.map((a, i) => (i === index ? next : a)));
        const replace = (next: RuleAction) =>
          change(
            action.requirePrevious ? { ...next, requirePrevious: true } : next,
          );
        const option = (
          field: "requirePrevious" | "runLate",
          label: string,
          detail: string,
        ) => (
          <RuleHelp
            label={label}
            detail={detail}
            className="text-xs font-normal text-muted-foreground"
          >
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                className="size-3.5"
                checked={!!action[field]}
                onChange={(e) =>
                  change({
                    ...action,
                    [field]: e.target.checked || undefined,
                    approved: undefined,
                  })
                }
              />
              {label}
            </label>
          </RuleHelp>
        );
        // Removing a step must never move its direct dependency to another step.
        const without = () =>
          actions.flatMap((a, i) => {
            if (i === index) return [];
            if (i === index + 1 && a.requirePrevious)
              return [
                { ...a, requirePrevious: undefined, approved: undefined },
              ];
            return [a];
          });
        return (
          <RuleStep
            key={index}
            actionNumber={index + 1}
            removeAriaLabel="Remove action"
            leftContent={
              <ActionPicker
                source={source}
                mailboxId={mailboxId}
                value={action.kind}
                onChange={replace}
              />
            }
            rightContent={
              <>
                {(index > 0 || timerTrigger(draft.trigger)) && (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    {index > 0 &&
                      option(
                        "requirePrevious",
                        `Require action ${index}`,
                        "Skip this action if the previous action was skipped, such as when another label won its group. A failed action always stops the chain.",
                      )}
                    {timerTrigger(draft.trigger) &&
                      option(
                        "runLate",
                        "Run if over 24 hours late",
                        "If the app was offline for more than a day after the timer fired, run this action when it returns. Required earlier actions must still be available. Leave this off for time-sensitive reminders.",
                      )}
                  </div>
                )}
                <ActionFields
                  colors={colors}
                  hasPrevious={index > 0}
                  mailboxId={mailboxId}
                  source={source}
                  action={action}
                  onChange={replace}
                >
                  {isLabelAction(action) && (
                    <RuleGroupPicker
                      draft={draft}
                      action={action}
                      rules={rules}
                      inferred={inferred}
                      change={change}
                    />
                  )}
                </ActionFields>
              </>
            }
            onRemove={length > 1 ? () => onChange(without()) : undefined}
          />
        );
      })}
      {length < maxActions && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          Icon={Plus}
          onClick={() => onChange([...actions, blankAction(source)])}
        >
          Add Action
        </Button>
      )}
    </div>
  );
}
