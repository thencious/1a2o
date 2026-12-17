"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import {
  BookUser,
  CalendarDays,
  Check,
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
  domainNames,
  domains,
  newAction,
  type Domain,
  type RuleAction,
} from "@/utils/automation/workspace";

const icons = {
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
  onChange: (action: RuleAction) => void;
  disabled?: boolean;
  className?: string;
};
export function ActionPicker({
  source,
  value,
  onChange,
  disabled,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(source);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const hover = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const accounts = useAccounts(open);
  const integrations = useIntegrationActionsEnabled();
  const supported = mailboxActions({
    provider:
      accounts.data?.emailAccounts.find((a) =>
        isMicrosoftProvider(a.account?.provider ?? ""),
      )?.account?.provider ?? "",
    existingActionTypes: [],
    integrationActionsEnabled: integrations,
    includeAdvanced: true,
  });
  const items = (domain: Domain) =>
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
    const index =
      document.activeElement instanceof HTMLButtonElement
        ? buttons.indexOf(document.activeElement)
        : -1;
    const start =
      buttons.find((b) => b.getAttribute("aria-selected") === "true") ??
      buttons[0];
    const target =
      index === -1
        ? start
        : buttons[(index + delta + buttons.length) % buttons.length];
    target?.focus();
    if (col === "tabs" && target) setActive(target.value as Domain);
  }
  function keys(event: KeyboardEvent) {
    const col = (event.target as HTMLElement).dataset.col;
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
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-label="Action type"
          aria-controls={id}
          aria-expanded={open}
          title={`${domainNames[current]} · ${selectedLabel}`}
          disabled={disabled}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive(current);
              setOpen(true);
            }
          }}
          className={cn(
            "flex h-10 w-full items-center gap-2 rounded-md border border-input bg-background px-3 text-left text-sm hover:bg-muted focus-visible:ring-2 disabled:opacity-60 sm:w-52",
            className,
          )}
        >
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{selectedLabel}</span>
          <ChevronDown className="size-4 shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      <PickerContent
        ref={box}
        align="start"
        onKeyDown={keys}
        className="grid h-auto w-[min(27rem,calc(100vw-24px))] grid-cols-[38%_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] rounded-xl border-border bg-popover text-sm text-popover-foreground shadow-xl dark:border-border dark:text-popover-foreground"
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
          {domains.map((d) => {
            const TabIcon = icons[d];
            return (
              <button
                type="button"
                key={d}
                data-col="tabs"
                role="option"
                value={d}
                aria-selected={active === d}
                className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-muted-foreground hover:text-foreground aria-selected:bg-muted aria-selected:text-foreground"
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
                <span className="flex-1">{domainNames[d]}</span>
                {active === d && <ChevronRight className="size-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
        {/* Only the destination column sets the menu height. */}
        <div
          key={active}
          id={id}
          role="listbox"
          aria-label={`${domainNames[active]} actions`}
          className="min-h-0 overflow-y-auto overscroll-contain p-1.5 [contain:size] [scrollbar-width:thin]"
        >
          {items(active).map((item) => (
            <button
              key={item.value}
              value={item.value}
              type="button"
              data-col="actions"
              role="option"
              aria-selected={item.value === value}
              className={cn(
                "flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-accent focus-visible:bg-accent aria-selected:font-medium",
                item.dividerBefore && "mt-1 border-t",
              )}
              onClick={() => {
                if (item.value !== value) onChange(newAction(item.value));
                setOpen(false);
              }}
            >
              {item.label}
              {item.value === value && <Check className="size-4 shrink-0" />}
            </button>
          ))}
        </div>
      </PickerContent>
    </Popover>
  );
}
