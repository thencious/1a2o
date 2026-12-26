"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  Popover,
  PickerContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/utils";
import { triggerHelp, type TriggerChoice } from "@/utils/automation/rule-help";
import { triggers } from "@/utils/automation/workspace";
import { mailScopeName } from "@/utils/automation/mail-triggers";
import { RuleHelp } from "@/components/RuleHelp";

const triggerNames = {
  ...triggers,
  inbox: "New email · this inbox",
  thread: "New thread · this inbox",
};

type Choice<T extends string> = {
  value: T;
  label: string;
  detail: string;
  unavailable?: string;
};
type PickerProps<T extends string> = {
  label: string;
  value: T;
  onChange: (value: T) => void;
  className?: string;
};

export function InboxScopePicker({
  value,
  current,
  change,
  accounts,
  reason,
  restrictAll,
}: {
  value?: string;
  current?: string;
  change: (mailboxId?: string) => void;
  accounts?: { id: string; email: string }[];
  reason?: string;
  restrictAll?: string;
}) {
  const className =
    "ml-auto h-8 w-auto max-w-full min-w-0 text-sm [&_button[role=combobox]]:h-8 [&_button[role=combobox]]:gap-1.5 [&_button[role=combobox]]:px-2";
  if (reason)
    return (
      <RuleHelp
        className={className}
        label={mailScopeName(!!value)}
        detail={reason}
      />
    );
  const labels = new Map(accounts?.map(({ id, email }) => [id, email]));
  if (current && !labels.has(current)) labels.set(current, mailScopeName(true));
  if (value && !labels.has(value))
    labels.set(value, "Selected inbox unavailable");
  return (
    <RulePicker
      label="Inbox scope"
      className={className}
      options={[
        ...Array.from(labels, ([id, email]) => ({
          value: id,
          label: email,
          detail: `Only check ${email}. Mail actions use this account and the email that triggered the automation.`,
        })),
        {
          value: "",
          label: mailScopeName(false),
          detail:
            restrictAll ??
            "Check all connected inboxes. Each mail action uses the account that received or sent the matching email.",
          unavailable: restrictAll,
        },
      ]}
      value={value ?? ""}
      onChange={(id) => change(id || undefined)}
    />
  );
}

export function TriggerPicker<T extends TriggerChoice>({
  options,
  unavailable,
  ...props
}: PickerProps<T> & {
  options: T[];
  unavailable?: (value: T) => string | undefined;
}) {
  return (
    <RulePicker
      {...props}
      wrap
      options={options.map((value) => {
        const reason = unavailable?.(value);
        return {
          value,
          label: triggerNames[value],
          detail: reason ?? triggerHelp(value),
          unavailable: reason,
        };
      })}
    />
  );
}

export function RuleOption<T extends string>({
  value,
  label,
  detail,
  unavailable,
  selected,
  onSelect,
  column,
  className,
}: Choice<T> & {
  column?: "actions";
  selected: boolean;
  onSelect: () => void;
  className?: string;
}) {
  return (
    <RuleHelp
      label={label}
      detail={detail}
      className={cn(
        "flex w-full gap-0 rounded-lg pr-2.5 hover:bg-accent focus-within:bg-accent",
        className,
      )}
    >
      <button
        value={value}
        type="button"
        data-col={column}
        role="option"
        aria-selected={selected}
        className="flex min-h-9 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-lg px-2.5 py-1.5 text-left [overflow-wrap:anywhere] aria-selected:font-medium aria-disabled:opacity-50 aria-disabled:cursor-not-allowed"
        aria-disabled={!!unavailable}
        onClick={unavailable ? undefined : onSelect}
      >
        {label}
        {selected && <Check className="size-4 shrink-0" />}
      </button>
    </RuleHelp>
  );
}

export function RulePicker<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
  placeholder,
  required,
  wrap,
}: PickerProps<T> & {
  options: Choice<T>[];
  wrap?: boolean;
  placeholder?: string;
  required?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", time: 0 });
  const selected = options.find((o) => o.value === value);
  const caption = selected?.label ?? placeholder ?? label;

  function focus(index: number) {
    list.current
      ?.querySelectorAll<HTMLButtonElement>('[role="option"]')
      [Math.max(0, index)]?.focus();
  }
  function keys(e: KeyboardEvent) {
    if (
      e.altKey ||
      e.metaKey ||
      e.ctrlKey ||
      e.nativeEvent.isComposing ||
      !options.length
    )
      return;
    const target = (e.target as HTMLElement).closest("[data-rule-term]");
    if (!target) return;
    const index = Array.from(list.current?.children ?? []).indexOf(target);
    const count = options.length;
    let next: number;
    if (e.key === "ArrowDown") next = (index + 1) % count;
    else if (e.key === "ArrowUp") next = (index - 1 + count) % count;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = count - 1;
    else if (e.key.length === 1 && e.key !== " ") {
      const now = Date.now();
      const old = search.current;
      const key = e.key.toLowerCase();
      const text =
        now - old.time < 650 && old.text !== key ? old.text + key : key;
      search.current = { text, time: now };
      const start = index + (text.length === 1 ? 1 : 0);
      const offset = options.findIndex((_, i) =>
        options[(start + i + count) % count].label
          .toLowerCase()
          .startsWith(text),
      );
      if (offset < 0) return;
      next = (start + offset + count) % count;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    focus(next);
  }

  const control = (
    <PopoverTrigger asChild>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-required={required}
        aria-controls={id}
        aria-label={label}
        value={value}
        disabled={!options.length}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          "flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-background px-3 text-left text-sm font-normal hover:bg-muted focus-visible:ring-2 disabled:opacity-60",
          wrap &&
            "max-sm:h-auto max-sm:min-h-10 max-sm:py-1.5 max-[380px]:text-xs max-[380px]:px-2",
        )}
      >
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            wrap && "max-sm:whitespace-normal",
          )}
        >
          {caption}
        </span>
        <ChevronDown className="size-4 shrink-0 opacity-60" />
      </button>
    </PopoverTrigger>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {selected ? (
        <RuleHelp
          label={caption}
          detail={selected.detail}
          className={cn("flex w-full gap-1.5", className)}
        >
          {control}
        </RuleHelp>
      ) : (
        <span className={cn("flex w-full min-w-0", className)}>{control}</span>
      )}
      <PickerContent
        id={id}
        role="listbox"
        aria-label={label}
        align="start"
        ref={list}
        onKeyDown={keys}
        onCloseAutoFocus={(e) => {
          if (list.current?.dataset.state === "open") e.preventDefault();
        }}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          search.current = { text: "", time: 0 };
          focus(options.findIndex((o) => o.value === value));
        }}
        className="h-auto max-h-[min(21rem,var(--radix-popover-content-available-height))] w-[max(17rem,var(--radix-popover-trigger-width))] overflow-y-auto overscroll-contain rounded-xl border-border bg-popover p-1.5 text-sm text-popover-foreground shadow-xl [scrollbar-width:thin] dark:border-border dark:text-popover-foreground"
      >
        {options.map((option) => (
          <RuleOption
            key={option.value}
            {...option}
            selected={option.value === value}
            onSelect={() => {
              if (option.value !== value) onChange(option.value);
              setOpen(false);
            }}
          />
        ))}
      </PickerContent>
    </Popover>
  );
}
