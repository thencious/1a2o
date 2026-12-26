"use client";

import { ChevronDown, Plus } from "lucide-react";
import { useId, useRef, useState, type ComponentProps } from "react";
import { PickerContent, Popover, PopoverAnchor } from "@/components/ui/popover";

type Props = Omit<ComponentProps<"input">, "value" | "onChange" | "list"> & {
  options: { id: string; name?: string }[];
  value: string;
  onValueChange: (value: string) => void;
  createOption?: (input: string) => string;
};

// Suggestions are optional. Only choosing a row may replace what someone typed.
export function SuggestionInput({
  options,
  value,
  onValueChange,
  createOption,
  onFocus,
  ...props
}: Props) {
  const list = useId();
  const input = useRef<HTMLInputElement>(null);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [active, setActive] = useState<string>();
  const query = createOption?.(value) ?? "";
  const key = (text: string) => text.normalize("NFKC").toLowerCase();
  const existing = query && options.find((o) => key(o.id) === key(query));
  const add = query && !existing && !!createOption;
  const visible = open && !props.disabled && (options.length > 0 || !!add);
  const results: Array<Props["options"][number] & { create?: boolean }> =
    visible
      ? options.filter(
          (o) =>
            !filter ||
            key(o.id).includes(filter) ||
            (o.name && key(o.name).includes(filter)),
        )
      : [];
  if (add && filter) results.unshift({ id: query, create: true });
  else if (add) results.push({ id: query });
  const index = results.findIndex((o) => o.id === active);
  const rowId = (i: number) => `${list}-${i}`;
  function toggle(next: boolean) {
    setOpen(next);
    setFilter("");
    setActive(undefined);
  }
  function choose(id: string) {
    onValueChange(id);
    toggle(false);
  }

  const control = (
    <input
      {...props}
      ref={input}
      role="combobox"
      aria-expanded={visible}
      aria-autocomplete="list"
      aria-controls={visible ? list : undefined}
      aria-activedescendant={index >= 0 ? rowId(index) : undefined}
      autoComplete="off"
      value={value}
      onFocus={(e) => {
        onFocus?.(e);
        toggle(true);
      }}
      onClick={() => {
        if (!open) toggle(true);
      }}
      onChange={(e) => {
        const next = e.target.value;
        onValueChange(next);
        setOpen(true);
        setFilter(key(createOption?.(next) ?? next.trim()));
        setActive(undefined);
      }}
      onBlur={() => {
        if (!visible) toggle(false);
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (visible && e.key === "Enter") {
          e.preventDefault();
          if (index >= 0) choose(results[index].id);
          else if (query) choose(existing ? existing.id : query);
          else toggle(false);
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          if (!visible) return toggle(true);
          if (!results.length) return;
          const first = e.key === "ArrowDown" ? 0 : results.length - 1;
          const next =
            index < 0
              ? first
              : (index + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
                results.length;
          setActive(results[next].id);
          document
            .getElementById(rowId(next))
            ?.scrollIntoView?.({ block: "nearest" });
        }
      }}
    />
  );
  return (
    <Popover open={visible} onOpenChange={toggle}>
      <PopoverAnchor asChild>
        {createOption ? (
          <div className="relative min-w-0">
            {control}
            <button
              type="button"
              ref={toggleButton}
              tabIndex={-1}
              aria-label={`Show ${props["aria-label"] ?? "suggestions"}`}
              aria-expanded={visible}
              disabled={props.disabled}
              className="absolute inset-y-0 right-0 grid w-9 place-items-center text-muted-foreground hover:text-foreground"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                input.current?.focus();
                toggle(!visible);
              }}
            >
              <ChevronDown className="size-4" aria-hidden />
            </button>
          </div>
        ) : (
          control
        )}
      </PopoverAnchor>
      <PickerContent
        id={list}
        role="listbox"
        aria-label={props["aria-label"] ?? props.placeholder}
        align="start"
        className="h-60 w-[max(18rem,var(--radix-popover-trigger-width))] overflow-y-auto overscroll-contain border-border bg-popover p-1 text-sm text-popover-foreground dark:border-border dark:text-popover-foreground"
        style={
          createOption
            ? {
                width: "var(--radix-popover-trigger-width)",
                height: Math.min(6, Math.max(2, options.length)) * 32 + 10,
              }
            : undefined
        }
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          if (
            e.target === input.current ||
            toggleButton.current?.contains(e.target as Node)
          )
            e.preventDefault();
        }}
        onMouseDown={(e) => e.preventDefault()}
      >
        {results.map((option, i) => (
          <button
            type="button"
            tabIndex={-1}
            role="option"
            id={rowId(i)}
            key={option.id}
            aria-selected={index === i}
            className="block w-full cursor-pointer rounded px-2 py-1.5 text-left [overflow-wrap:anywhere] hover:bg-accent aria-selected:bg-accent"
            onClick={() => choose(option.id)}
          >
            {option.create ? (
              <span className="flex items-center gap-1.5">
                <Plus aria-hidden className="size-4 shrink-0" />
                Create “{option.id}”
              </span>
            ) : (
              option.id
            )}
            {option.name && option.name !== option.id && (
              <span className="block text-xs text-muted-foreground">
                {option.name}
              </span>
            )}
          </button>
        ))}
        {!results.length && (
          <div role="status" className="p-2 text-sm text-muted-foreground">
            No matching suggestions
          </div>
        )}
      </PickerContent>
    </Popover>
  );
}
