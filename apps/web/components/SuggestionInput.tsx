"use client";

import { useId, useRef, useState, type ComponentProps } from "react";
import { PickerContent, Popover, PopoverAnchor } from "@/components/ui/popover";

type Props = Omit<ComponentProps<"input">, "value" | "onChange" | "list"> & {
  options: { id: string; name?: string }[];
  value: string;
  onValueChange: (value: string) => void;
};

// Suggestions are optional. Only choosing a row may replace what someone typed.
export function SuggestionInput({
  options,
  value,
  onValueChange,
  onFocus,
  ...props
}: Props) {
  const list = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [active, setActive] = useState<string>();
  const visible = open && !props.disabled && options.length > 0;
  const results = visible
    ? options.filter(
        (o) =>
          !filter ||
          o.id.toLowerCase().includes(filter) ||
          o.name?.toLowerCase().includes(filter),
      )
    : [];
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

  return (
    <Popover open={visible} onOpenChange={toggle}>
      <PopoverAnchor asChild>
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
            setFilter(next.trim().toLowerCase());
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
              else toggle(false);
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              if (!visible) return toggle(true);
              if (!results.length) return;
              const first = e.key === "ArrowDown" ? 0 : results.length - 1;
              const next =
                index < 0
                  ? first
                  : (index +
                      (e.key === "ArrowDown" ? 1 : -1) +
                      results.length) %
                    results.length;
              setActive(results[next].id);
              document
                .getElementById(rowId(next))
                ?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
      </PopoverAnchor>
      <PickerContent
        id={list}
        role="listbox"
        aria-label={props["aria-label"] ?? props.placeholder}
        align="start"
        className="h-60 w-[max(18rem,var(--radix-popover-trigger-width))] overflow-y-auto overscroll-contain border-border bg-popover p-1 text-sm text-popover-foreground dark:border-border dark:text-popover-foreground"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          if (e.target === input.current) e.preventDefault();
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
            {option.id}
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
