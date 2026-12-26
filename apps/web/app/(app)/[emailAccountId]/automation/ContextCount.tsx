"use client";
import { useState } from "react";

export const control = "ui-field h-9 max-w-full font-normal";

export function ContextCount({
  value,
  unit,
  label = "Context count",
  min = 1,
  suffix,
  change,
}: {
  value: number;
  unit: string;
  label?: string;
  min?: number;
  suffix?: string;
  change: (count: number) => void;
}) {
  const [editing, setEditing] = useState<string>();
  return (
    <label className="flex items-center gap-2 text-muted-foreground">
      <input
        className={`${control} w-20 px-2 tabular-nums max-sm:w-16`}
        inputMode="numeric"
        aria-label={label}
        type="number"
        min={min}
        required
        value={editing ?? value}
        onBlur={() => setEditing(undefined)}
        onChange={(e) => {
          setEditing(e.target.value);
          if (e.target.validity.valid) change(e.target.valueAsNumber);
        }}
      />
      <span>
        {value === 1 ? unit.slice(0, -1) : unit}
        {suffix && ` ${suffix}`}
      </span>
    </label>
  );
}
