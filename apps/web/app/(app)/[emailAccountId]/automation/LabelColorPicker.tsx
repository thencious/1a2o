"use client";

import { Check, ChevronDown, Pipette, RotateCcw } from "lucide-react";
import { useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { LabelChip, LabelSwatch } from "@/components/workspace/LabelChip";
import { CHIP_COLORS, type LabelColor } from "@/utils/automation/label-colors";
import type { LabelDomain } from "@/utils/automation/rule-labels";

export function LabelColorPicker({
  domain,
  name,
  value,
  canReset,
  onChange,
}: {
  domain: LabelDomain;
  name: string;
  value: LabelColor;
  canReset: boolean;
  onChange: (next: LabelColor | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const custom = value.startsWith("#");
  return (
    <div className="space-y-1">
      <span className="block">Color</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Label color"
            title={name ? `Label color · ${value}` : "Choose a label first"}
            className="ui-field flex h-9 w-full min-w-14 items-center justify-center gap-1.5 px-2 hover:border-foreground/40 disabled:cursor-default disabled:opacity-50"
            disabled={!name}
          >
            <LabelSwatch
              color={value}
              className="size-4 ring-1 ring-foreground/10"
            />
            <ChevronDown className="size-3.5 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={5}
          collisionPadding={10}
          aria-label="Label color"
          className="rule-picker-menu w-56 max-w-[calc(100vw-20px)] space-y-2 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-xs font-medium text-muted-foreground">
              Label color
            </span>
            <LabelChip domain={domain} name={name} tone={value} />
          </div>
          <div className="grid grid-cols-4 gap-1">
            {CHIP_COLORS.map((tone) => (
              <button
                key={tone}
                type="button"
                aria-label={tone}
                title={tone[0].toUpperCase() + tone.slice(1)}
                aria-pressed={value === tone}
                className="relative grid h-9 place-items-center rounded-lg outline-offset-1 hover:bg-foreground/10 focus-visible:outline focus-visible:outline-1 aria-pressed:bg-foreground/10"
                onClick={() => {
                  onChange(tone);
                  setOpen(false);
                }}
              >
                <LabelSwatch color={tone} className="size-5" />
                {value === tone && (
                  <Check
                    className="absolute size-3.5 text-background"
                    strokeWidth={3}
                  />
                )}
              </button>
            ))}
          </div>
          <label className="relative flex h-9 items-center gap-2 rounded-lg px-2 text-sm hover:bg-foreground/10 focus-within:ring-1 focus-within:ring-ring">
            <Pipette className="size-4 text-muted-foreground" />
            Custom
            {custom && (
              <span className="ml-auto font-mono text-xs text-muted-foreground">
                {value}
              </span>
            )}
            <input
              type="color"
              aria-label="Custom label color"
              value={custom ? value : "#629ff5"}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              onChange={(e) => onChange(e.currentTarget.value as `#${string}`)}
            />
          </label>
          <button
            type="button"
            className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-sm hover:bg-foreground/10 disabled:pointer-events-none disabled:opacity-40"
            disabled={!canReset}
            onClick={() => {
              onChange(null);
              setOpen(false);
            }}
          >
            <RotateCcw className="size-4 text-muted-foreground" />
            Use default
          </button>
        </PopoverContent>
      </Popover>
    </div>
  );
}
