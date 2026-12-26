"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import {
  Layers,
  BookUser,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ListChecks,
  Mail,
  MessagesSquare,
  NotebookPen,
  Terminal,
} from "lucide-react";
import {
  Popover,
  PickerContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { RuleOption } from "./RulePicker";
import { ActionName } from "@/components/RuleHelp";
import { actionHelp } from "@/utils/automation/rule-help";
import { cn } from "@/utils";
import { useAccounts } from "@/hooks/useAccounts";
import { useIntegrationActionsEnabled } from "@/hooks/useFeatureFlags";
import { mailboxActions } from "@/utils/automation/mail-options";
import {
  isMailOperation,
  mailOperations,
} from "@/utils/automation/action-catalog";

import { getActionIcon } from "@/utils/action-display";
import { isMicrosoftProvider } from "@/utils/email/provider-types";

import {
  actionDomain,
  actionsFor,
  type ActionKind,
  actionNames,
  actionGroups,
  type ActionGroup,
  newAction,
  type Domain,
  type RuleAction,
} from "@/utils/automation/workspace";

const groups = Object.keys(actionGroups) as ActionGroup[];
const icons = {
  general: Layers,
  mail: Mail,
  messages: MessagesSquare,
  calendars: CalendarDays,
  tasks: ListChecks,
  notes: NotebookPen,
  agents: Terminal,
  contacts: BookUser,
};
type Props = {
  source: Domain;
  value: ActionKind;
  mailboxId?: string;
  onChange: (action: RuleAction) => void;
  disabled?: boolean;
  className?: string;
};
export function ActionPicker({
  source,
  value,
  mailboxId,
  onChange,
  disabled,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<ActionGroup>(source);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const hover = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const accounts = useAccounts(open);
  const integrations = useIntegrationActionsEnabled();
  const supported = mailboxActions({
    provider:
      accounts.data?.emailAccounts.find((a) =>
        mailboxId
          ? a.id === mailboxId
          : isMicrosoftProvider(a.account?.provider ?? ""),
      )?.account?.provider ?? "",
    existingActionTypes: [],
    integrationActionsEnabled: integrations,
    includeAdvanced: true,
  });
  const items = (domain: ActionGroup) =>
    actionsFor(domain)
      .filter((kind) => !isMailOperation(kind) || supported.includes(kind))
      .map((kind) => ({
        value: kind,
        label: actionNames[kind],
        dividerBefore: kind === "mail.integration",
      }));
  const current = actionDomain(value);
  const selectedLabel = actionNames[value];
  const Icon = isMailOperation(value)
    ? getActionIcon(mailOperations[value].type)
    : icons[current];
  function focus(col: string, delta = 0) {
    const buttons = Array.from(
      box.current?.querySelectorAll<HTMLButtonElement>(`[data-col="${col}"]`) ??
        [],
    );
    const focused = document.activeElement;
    const owner =
      focused
        ?.closest("[data-rule-term]")
        ?.querySelector<HTMLButtonElement>('[role="option"]') ?? focused;
    const index =
      owner instanceof HTMLButtonElement ? buttons.indexOf(owner) : -1;
    const start =
      buttons.find((b) => b.getAttribute("aria-selected") === "true") ??
      buttons[0];
    const target =
      index === -1
        ? start
        : buttons[(index + delta + buttons.length) % buttons.length];
    target?.focus();
    if (col === "tabs" && target) setActive(target.value as ActionGroup);
  }
  function keys(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    const col =
      target.dataset.col ??
      (target.closest("[data-rule-term]") ? "actions" : undefined);
    if (
      !col ||
      !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
    )
      return;
    clearTimeout(hover.current);
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "ArrowLeft") focus("tabs");
    else if (event.key === "ArrowRight") focus("actions");
    else focus(col, event.key === "ArrowUp" ? -1 : 1);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        clearTimeout(hover.current);
        if (next) setActive(current);
        setOpen(next);
      }}
    >
      <ActionName
        action={{ kind: value }}
        label={`${actionGroups[current]} · ${selectedLabel}`}
        className={cn("flex w-full min-w-0 gap-1.5", className)}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            role="combobox"
            aria-label="Action type"
            aria-haspopup="listbox"
            aria-controls={id}
            aria-expanded={open}
            disabled={disabled}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive(current);
                setOpen(true);
              }
            }}
            className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-background px-3 py-2 text-left text-sm hover:bg-muted focus-visible:ring-2 disabled:opacity-60"
          >
            <Icon className="size-4 shrink-0 text-muted-foreground" />
            <span className="hidden shrink-0 items-center gap-1 text-muted-foreground sm:flex">
              {actionGroups[current]}
              <ChevronRight className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1 font-medium leading-snug">
              {selectedLabel}
            </span>
            <ChevronDown className="size-4 shrink-0 opacity-60" />
          </button>
        </PopoverTrigger>
      </ActionName>
      <PickerContent
        ref={box}
        align="start"
        onKeyDown={keys}
        className="grid h-auto w-[min(32rem,calc(100vw-24px))] grid-cols-[min(38%,10.5rem)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] rounded-xl border-border bg-popover text-sm text-popover-foreground shadow-xl dark:border-border dark:text-popover-foreground"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          focus("actions");
        }}
        onCloseAutoFocus={(event) => {
          // The previous popup can finish closing after a keyboard reopen.
          if (box.current?.dataset.state === "open") event.preventDefault();
        }}
      >
        <div
          role="listbox"
          aria-label="Destination tab"
          className="min-h-0 overflow-y-auto overscroll-contain border-r bg-muted/30 p-1.5 [scrollbar-width:thin]"
        >
          {groups.map((d) => {
            const TabIcon = icons[d];
            return (
              <button
                type="button"
                key={d}
                data-col="tabs"
                role="option"
                value={d}
                aria-selected={active === d}
                className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-muted-foreground max-[380px]:gap-1 max-[380px]:px-1 max-[380px]:text-xs hover:text-foreground aria-selected:bg-muted aria-selected:text-foreground"
                onPointerEnter={(e) => {
                  clearTimeout(hover.current);
                  if (e.pointerType === "mouse")
                    hover.current = setTimeout(() => setActive(d), 125);
                }}
                onPointerLeave={() => clearTimeout(hover.current)}
                onClick={() => {
                  clearTimeout(hover.current);
                  setActive(d);
                }}
                onFocus={() => setActive(d)}
              >
                <TabIcon className="hidden size-4 shrink-0 min-[400px]:block" />
                <span className="flex-1">{actionGroups[d]}</span>
                {active === d && (
                  <ChevronRight className="size-3.5 shrink-0 max-[350px]:hidden" />
                )}
              </button>
            );
          })}
        </div>
        {/* Only the destination column sets the menu height. */}
        <div
          key={active}
          id={id}
          role="listbox"
          aria-label={`${actionGroups[active]} actions`}
          className="min-h-0 overflow-y-auto overscroll-contain p-1.5 [contain:size] [scrollbar-width:thin]"
        >
          {items(active).map((item) => (
            <RuleOption
              key={item.value}
              column="actions"
              value={item.value}
              label={item.label}
              detail={actionHelp[item.value]}
              selected={item.value === value}
              className={item.dividerBefore ? "mt-1 border-t" : undefined}
              onSelect={() => {
                if (item.value !== value) onChange(newAction(item.value));
                setOpen(false);
              }}
            />
          ))}
        </div>
      </PickerContent>
    </Popover>
  );
}
