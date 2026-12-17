"use client";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/utils";
import {
  usageTypes,
  typeNames,
  chartBins,
  known,
  sumTotals,
  type DashboardData,
  type Measure,
  type Totals,
  type UsageType,
} from "@/utils/ai-usage/metrics";
import {
  amount,
  colors,
  coverage,
  dayLabel,
  dollars,
  formatValue,
  measures,
} from "./display";

type Range = 1 | 7 | 30;
type Bin = ReturnType<typeof chartBins>[number];

export function UsageTimeline({
  data,
  measure,
  filter,
  chooseDay,
}: {
  data: DashboardData;
  measure: Measure;
  filter: UsageType | null;
  chooseDay: (day: string) => void;
}) {
  const [range, setRange] = useState<Range>(7);
  const bins = chartBins(data, range, filter);
  const total = sumTotals(bins.map((b) => b.totals));
  const hourly = range === 1;
  return (
    <Card className="flex min-w-0 flex-[1.75_1_25rem] flex-col rounded-xl p-4 shadow-none sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          {measures[measure]} {hourly ? "by hour" : "over time"}
        </h2>
        <div
          role="group"
          aria-label="Chart range"
          className="flex items-center rounded-lg bg-foreground/[0.05] p-0.5 text-xs"
        >
          {([1, 7, 30] as const).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={n === range}
              className={cn(
                "rounded-md px-2.5 py-1 font-medium text-muted-foreground hover:text-foreground",
                n === range && "bg-background text-foreground shadow-sm",
              )}
              onClick={() => setRange(n)}
            >
              {n === 1 ? "Hourly" : `${n} days`}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-4 mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <span className="font-medium tabular-nums text-foreground">
          {formatValue(total, measure, true)}
        </span>
        <span>
          {hourly
            ? `${dayLabel(data.day)} · UTC`
            : `${dayLabel(bins[0].key)} – ${dayLabel(data.day)}`}
        </span>
        {total.calls > 0 &&
          measure !== "calls" &&
          known(total, measure) < total.calls && (
            <span>· {coverage(total, measure)}</span>
          )}
      </div>
      <Plot
        key={`${range}${measure}${filter}${data.day}`}
        bins={bins}
        measure={measure}
        range={range}
        onDate={chooseDay}
      />
    </Card>
  );
}
function Plot({
  bins,
  measure,
  range,
  onDate,
}: {
  bins: Bin[];
  measure: Measure;
  range: Range;
  onDate: (day: string) => void;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const peak = Math.max(...bins.map((b) => b.totals[measure]));
  const axis = axisTicks(peak, measure);
  const hourly = range === 1;
  const focus = index === null ? undefined : bins[index];
  const usingCost = measure === "cost";
  const hasValue = bins.some((b) => known(b.totals, measure) > 0);
  const hasCalls = bins.some((b) => b.totals.calls > 0);
  const empty = !hasCalls
    ? "No calls in this period"
    : hasValue
      ? usingCost
        ? "No charges reported"
        : "No tokens used"
      : usingCost
        ? "No prices reported for this period"
        : "No token counts for this period";
  return (
    <div
      className="relative flex min-h-[10.5rem] flex-1 pb-6"
      role="group"
      aria-label={`${measures[measure]} ${hourly ? "by hour" : "by day"}`}
    >
      <div
        aria-hidden
        className="flex shrink-0 flex-col justify-between pr-2 text-right text-[10px] tabular-nums leading-none text-muted-foreground"
      >
        {axis.map((n) => (
          <span key={n}>{usingCost ? dollars(n) : amount(n, true)}</span>
        ))}
      </div>
      <div className="relative my-[5px] flex min-w-0 flex-1">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 flex flex-col justify-between"
        >
          {axis.map((v) => (
            <div
              key={v}
              className="border-t border-dashed border-foreground/10"
            />
          ))}
        </div>
        {bins.map((bin, i) => {
          const tick = hourly
            ? i % 4 === 0
            : range === 7 || i % 6 === 0 || i === 29;
          const label = hourly
            ? `${bin.key.padStart(2, "0")}:00`
            : dayLabel(bin.key);
          const printed = hourly
            ? bin.key.padStart(2, "0")
            : range === 7
              ? dayOfWeek(bin.key)
              : bin.key.slice(8);
          const selected = range !== 1 && i === bins.length - 1;
          return (
            <button
              key={bin.key}
              type="button"
              aria-label={`${label} · ${formatValue(bin.totals, measure)} ${measures[measure]}`}
              aria-current={selected ? "date" : undefined}
              className={cn(
                "relative flex min-w-0 flex-1 items-end justify-center rounded-t-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/50",
                index === i && "bg-foreground/[0.06]",
              )}
              onClick={() => {
                if (hourly) setIndex(i);
                else onDate(bin.key);
              }}
              onPointerEnter={() => setIndex(i)}
              onPointerLeave={() => setIndex(null)}
              onBlur={() => setIndex(null)}
              onFocus={() => setIndex(i)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setIndex(null);
              }}
            >
              <span
                className={cn(
                  "flex max-w-10 flex-col-reverse overflow-hidden rounded-t-[3px]",
                  range === 7 ? "w-[64%]" : "w-[72%]",
                )}
                style={{ height: `${(bin.totals[measure] / axis[0]) * 100}%` }}
              >
                {usageTypes.map((type) => {
                  const part = bin.types.get(type)?.[measure] ?? 0;
                  if (!part) return null;
                  return (
                    <span
                      key={type}
                      style={{
                        backgroundColor: colors[type],
                        flexGrow: (part / bin.totals[measure]) * 1000,
                      }}
                    />
                  );
                })}
              </span>
              {tick && (
                <span
                  className={cn(
                    "absolute -bottom-5 whitespace-nowrap text-[11px] text-muted-foreground",
                    selected && "font-semibold text-foreground",
                  )}
                >
                  {printed}
                </span>
              )}
            </button>
          );
        })}
        {!peak && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <p className="max-w-full rounded-lg bg-card px-2 py-1 text-center text-xs text-muted-foreground">
              {empty}
            </p>
          </div>
        )}
        {focus && index != null && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-20 w-52 max-w-full space-y-1.5 rounded-xl border border-foreground/10 bg-popover p-3 text-xs text-popover-foreground shadow-xl"
            style={{
              top: 0,
              left: `clamp(0px,calc(${((index + 0.5) / bins.length) * 100}% - 6.5rem),max(0px,100% - 13rem))`,
            }}
          >
            <div className="flex justify-between gap-2 font-semibold">
              <span>
                {hourly
                  ? `${focus.key.padStart(2, "0")}:00 UTC`
                  : dayLabel(focus.key, true)}
              </span>
              <span>{formatValue(focus.totals, measure)}</span>
            </div>
            {usageTypes.map((type) => {
              const row = focus.types.get(type);
              if (!row?.calls) return null;
              return (
                <div key={type} className="flex items-center gap-1.5">
                  <TypeDot type={type} />
                  <span className="mr-auto truncate">{typeNames[type]}</span>
                  <span className="tabular-nums">
                    {formatValue(row, measure, true)}
                  </span>
                </div>
              );
            })}
            {!!focus.totals.blocked && (
              <div className="text-muted-foreground">
                {amount(focus.totals.blocked)} blocked locally
              </div>
            )}
            {measure !== "calls" && (
              <div className="text-muted-foreground">
                {coverage(focus.totals, measure)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function TypeDot({ type }: { type: UsageType }) {
  return (
    <span
      aria-hidden
      className="inline-block size-2 shrink-0 rounded-full"
      style={{ backgroundColor: colors[type] }}
    />
  );
}
export function Segments({
  types,
  measure,
  max,
}: {
  types: Map<UsageType, Totals>;
  measure: Measure;
  max: number;
}) {
  const segments = usageTypes.filter((key) => types.get(key)?.[measure]);
  return (
    <div
      className="flex h-1.5 w-full min-w-10 overflow-hidden rounded-full bg-foreground/[0.07]"
      title={segments
        .map((k) => `${typeNames[k]} · ${formatValue(types.get(k)!, measure)}`)
        .join("\n")}
    >
      {segments.map((k) => (
        <span
          key={k}
          style={{
            width: `${(types.get(k)![measure] / Math.max(max, Number.EPSILON)) * 100}%`,
            backgroundColor: colors[k],
          }}
        />
      ))}
    </div>
  );
}
function dayOfWeek(day: string) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  });
}
function axisTicks(peak: number, measure: Measure) {
  const raw = peak / 4;
  const order = 10 ** Math.floor(Math.log10(raw || 1));
  const step =
    ([1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10].find(
      (n) => n * order >= raw,
    ) ?? 10) * order;
  const value =
    measure === "cost"
      ? Math.max(0.000_001, step)
      : Math.max(1, Math.ceil(step));
  return [4, 3, 2, 1, 0].map((i) => i * value);
}
