"use client";

import { CircleHelp } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { cn } from "@/utils";
import {
  actionHelp,
  stepHelp,
  triggerHelp,
  type TriggerChoice,
} from "@/utils/automation/rule-help";
import type {
  Domain,
  RuleAction,
  Workflow,
} from "@/utils/automation/workspace";
import { isLabelAction, labelPriority } from "@/utils/automation/rule-labels";
import { groupName, allLabels } from "@/utils/automation/rule-priority";
import { actionSummary } from "@/utils/automation/rule-editor";
import { decodeWorkspaceAction } from "@/utils/automation/mail-action";
import { mailKind } from "@/utils/automation/action-catalog";
import { useRuleFunctions } from "@/hooks/useWorkflows";
import { useLabelColors } from "@/providers/LabelColorsProvider";
import {
  chipColorForLabel,
  labelColorId,
  labelDestination,
} from "@/utils/automation/label-colors";
import { LabelSwatch } from "@/components/workspace/LabelChip";

type Term = {
  label: string;
  children?: ReactNode;
  className?: string;
  tabIndex?: number;
};

export function StepName({
  name,
}: {
  name: keyof typeof stepHelp | "Actions";
}) {
  return (
    <RuleHelp
      label={name}
      detail={stepHelp[name === "Actions" ? "Action" : name]}
    />
  );
}

export function TriggerName({
  trigger,
  rule,
  ...props
}: Term & { trigger: TriggerChoice; rule?: Partial<Workflow> }) {
  return <RuleHelp {...props} detail={triggerHelp(trigger, rule)} />;
}

export function ActionName({
  action,
  source,
  rule,
  label = actionSummary(action, source),
  ...props
}: Omit<Term, "label"> & {
  action: RuleAction;
  rule?: Workflow;
  label?: string;
  source?: Domain;
}) {
  const name = action.operation?.name;
  const summary = action.requirePrevious ? `Then ${label}` : label;
  const exclusive =
    rule && isLabelAction(action) && groupName(labelPriority(rule, action));
  const group = exclusive || action.labelGroup;
  const description = group ? `${summary} · ${group}` : summary;
  const destination = labelDestination(action);
  const colors = useLabelColors();
  return name ? (
    <FunctionName {...props} label={summary} name={name} />
  ) : (
    <RuleHelp
      {...props}
      label={description}
      detail={
        exclusive
          ? `${actionHelp[action.kind]} ${exclusive === allLabels ? "Only this label stays on the item." : `Only the first matching exclusive label in “${group}” applies to this item.`}`
          : actionHelp[action.kind]
      }
    >
      {rule && destination && action.label && !props.children ? (
        <>
          <LabelSwatch
            color={
              colors[labelColorId(destination, action.label)] ??
              chipColorForLabel(action.label, destination)
            }
            className="mr-0.5 size-2.5"
          />
          <span className="min-w-0">{description}</span>
        </>
      ) : (
        props.children
      )}
    </RuleHelp>
  );
}

export function MailActionName({
  action,
  ...props
}: Term & {
  action: { type: string } & Parameters<typeof decodeWorkspaceAction>[0];
}) {
  const workspace =
    action.type === "INTEGRATION" && decodeWorkspaceAction(action);
  const kind = mailKind(action.type);
  if (workspace) return <ActionName {...props} action={workspace} />;
  return kind ? <ActionName {...props} action={{ kind }} /> : props.label;
}

function FunctionName({ name, ...props }: Term & { name: string }) {
  const { data } = useRuleFunctions();
  return (
    <RuleHelp
      {...props}
      detail={
        data?.find((f) => f.name === name)?.description ||
        actionHelp["general.operation"]
      }
    />
  );
}

// One continuous hover target. Keep the help button beside the real control
// so a tap can never select an option, submit the form or open the rule.
export function RuleHelp({
  label,
  detail,
  children,
  className,
  tabIndex,
}: Term & { detail: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<"hover" | "pinned" | null>(null);
  const pinned = mode === "pinned";
  if (!detail) return children ?? label;
  return (
    <Tooltip.Provider>
      <Tooltip.Root
        delayDuration={300}
        disableHoverableContent
        open={!!mode}
        onOpenChange={(open) => {
          // Let Radix finish each hover, including the one that was pinned.
          // A pending hover on a neighbouring option must not replace a pin.
          if (open && document.querySelector("[data-rule-help-pinned]")) return;
          setMode((current) =>
            current === "pinned" ? current : open ? "hover" : null,
          );
        }}
      >
        <Tooltip.Trigger
          asChild
          onClick={(e) => {
            if (!button.current?.contains(e.target as Node)) return;
            // Let the trigger cancel its delayed hover even on a rapid double tap.
            e.stopPropagation();
            setMode(pinned ? null : "pinned");
          }}
          onFocus={(e) => {
            // Focus on a picker option belongs to the picker, not its help.
            if (
              e.target !== button.current ||
              !button.current?.matches(":focus-visible")
            )
              e.preventDefault();
          }}
        >
          <span
            data-rule-term=""
            className={cn(
              "inline-flex min-w-0 max-w-full items-center gap-1 align-middle",
              className,
            )}
          >
            {children ?? <span className="min-w-0">{label}</span>}
            <button
              ref={button}
              type="button"
              tabIndex={tabIndex}
              aria-label={`Explain ${label}`}
              aria-describedby={mode ? id : undefined}
              aria-expanded={!!mode}
              data-rule-help-pinned={pinned ? "" : undefined}
              onBlur={() => setMode(null)}
              className="relative inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground/75 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-expanded:text-foreground after:absolute after:-inset-1"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <CircleHelp className="size-3.5" aria-hidden="true" />
            </button>
          </span>
        </Tooltip.Trigger>
        {mode && (
          <Tooltip.Portal>
            <Tooltip.Content
              id={id}
              side="top"
              sideOffset={7}
              collisionPadding={10}
              hideWhenDetached
              onEscapeKeyDown={() => setMode(null)}
              onPointerDownOutside={(e) => {
                if (button.current?.contains(e.target as Node))
                  e.preventDefault();
                else setMode(null);
              }}
              onClick={(e) => e.stopPropagation()}
              style={{ pointerEvents: pinned ? "auto" : "none" }}
              className="z-[100] max-h-[var(--radix-tooltip-content-available-height)] w-fit max-w-[min(20rem,calc(100vw-20px))] overflow-y-auto overscroll-contain whitespace-normal rounded-xl border border-border bg-popover px-3.5 py-3 text-left text-[13px] font-normal leading-5 text-popover-foreground shadow-xl [overflow-wrap:anywhere]"
            >
              <span className="mb-1 block font-semibold">{label}</span>
              <span className="block whitespace-pre-line">{detail}</span>
            </Tooltip.Content>
          </Tooltip.Portal>
        )}
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
