"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { RuleHelp } from "@/components/RuleHelp";
import { cooldownHelp } from "@/utils/automation/rule-help";
import {
  cooldownPart,
  cooldownUnits,
  changeCooldownPart,
} from "@/utils/automation/cooldown";
import { cn } from "@/utils";

type Props = { value?: number; onChange: (ms: number | undefined) => void };

export function RuleCooldown({ value = 0, onChange }: Props) {
  return (
    <div
      role="group"
      aria-label="Cooldown"
      className="flex min-w-0 flex-wrap items-center gap-2 text-sm"
    >
      <RuleHelp
        label="Cooldown"
        detail={cooldownHelp}
        className="font-normal text-muted-foreground"
      />
      <div className="inline-flex min-w-0 items-center gap-1">
        <div
          data-rule-field=""
          className="inline-flex min-w-0 flex-wrap items-center gap-0.5 rounded-lg border border-input p-1 text-xs tabular-nums"
        >
          {cooldownUnits.map((unit) => (
            <Part
              key={unit.short}
              unit={unit}
              value={cooldownPart(value, unit)}
              change={(part) =>
                onChange(changeCooldownPart(value, unit, part) || undefined)
              }
            />
          ))}
        </div>
        <span className="size-7 shrink-0">
          {value > 0 && (
            <button
              type="button"
              aria-label="Remove cooldown"
              title="Remove cooldown"
              onClick={() => onChange(undefined)}
              className="inline-flex size-full items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

function Part({
  unit,
  value,
  change,
}: {
  unit: (typeof cooldownUnits)[number];
  value: number;
  change: (part: number) => void;
}) {
  const [input, setInput] = useState<string>();
  const formatted = String(value).padStart(unit.short === "ms" ? 3 : 2, "0");
  return (
    <label className="inline-flex items-baseline gap-0.5 rounded px-0.5 py-0.5 text-muted-foreground hover:bg-muted focus-within:bg-muted focus-within:ring-1 focus-within:ring-ring">
      <input
        type="text"
        inputMode="numeric"
        role="spinbutton"
        aria-label={unit.name}
        aria-valuemin={0}
        aria-valuemax={unit.max}
        aria-valuenow={value}
        autoComplete="off"
        maxLength={String(unit.max).length}
        value={input ?? formatted}
        className={cn(
          "min-w-0 rounded-none border-0 bg-transparent p-0 text-right font-medium text-sm text-foreground outline-none focus:ring-0",
          unit.short === "d" && (input ?? formatted).length > 2
            ? "w-10"
            : unit.short === "ms"
              ? "w-8"
              : "w-6",
        )}
        onFocus={(event) => event.currentTarget.select()}
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.select();
        }}
        onChange={(event) => {
          const raw = event.currentTarget.value;
          if (!/^\d*$/.test(raw)) return;
          const next = Math.min(Number(raw), unit.max);
          setInput(Number(raw) > unit.max ? String(next) : raw);
          change(next);
        }}
        onBlur={() => setInput(undefined)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          event.stopPropagation();
          setInput(undefined);
          change(value + (event.key === "ArrowUp" ? 1 : -1));
        }}
      />
      <span aria-hidden="true">{unit.short}</span>
    </label>
  );
}
