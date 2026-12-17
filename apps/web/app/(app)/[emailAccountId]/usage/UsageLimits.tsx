import type { DashboardData } from "@/utils/ai-usage/metrics";
import { utcDate } from "@/utils/ai-usage/metrics";
import { Card } from "@/components/ui/card";
import { amount, colors, utcClock, dayLabel } from "./display";

export function UsageLimits({
  limits,
  plan,
}: Pick<DashboardData, "limits" | "plan">) {
  if (!limits && !plan) return null;
  return (
    <Card className="rounded-xl px-4 py-3.5 shadow-none sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Current limits</h2>
        {plan && (
          <span className="text-xs text-muted-foreground">
            Codex account · {dayLabel(utcDate(plan.at))}, {utcClock(plan.at)}{" "}
            UTC
          </span>
        )}
      </div>
      <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-x-7 gap-y-4">
        {limits && (
          <>
            <Gauge
              label="OpenRouter"
              current={limits.dailyUsed}
              maximum={limits.perDay}
              color={colors.free}
              note={`${limits.perMinute}/min · Resets 00:00 UTC`}
            />
            <Gauge
              label="Old email tagging"
              current={limits.backfillUsed}
              maximum={limits.backfillLimit}
              color={colors.free}
              note="Within OpenRouter allowance"
            />
          </>
        )}
        {plan?.windows.map((w) => (
          <Gauge
            key={w.minutes}
            label={`Codex · ${windowName(w.minutes)}`}
            current={w.used}
            maximum={100}
            percent
            color={colors.agents}
            note={`Resets ${dayLabel(utcDate(w.resetsAt))}, ${utcClock(w.resetsAt)} UTC`}
          />
        ))}
      </div>
    </Card>
  );
}

function windowName(minutes: number) {
  if (minutes === 10_080) return "weekly";
  if (minutes % 60 === 0) return `${minutes / 60} hours`;
  return `${minutes} min`;
}
function Gauge({
  label,
  current,
  maximum,
  color,
  note,
  percent,
}: {
  label: string;
  current: number;
  maximum: number;
  color: string;
  note: string;
  percent?: boolean;
}) {
  const value = maximum ? Math.min(100, (100 * current) / maximum) : 0;
  return (
    <div className="min-w-0 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <span>{label}</span>
        <span className="font-medium tabular-nums">
          {percent ? (
            `${current}%`
          ) : (
            <>
              {amount(current)}
              <span className="text-muted-foreground">
                {" "}
                / {amount(maximum)}
              </span>
            </>
          )}
        </span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
        className="my-2 h-1.5 overflow-hidden rounded-full bg-foreground/10"
      >
        <div
          className="h-full rounded-full"
          style={{
            width: `${value}%`,
            backgroundColor: value >= 95 ? "#f87171" : color,
          }}
        />
      </div>
      <p className="text-muted-foreground">{note}</p>
    </div>
  );
}
