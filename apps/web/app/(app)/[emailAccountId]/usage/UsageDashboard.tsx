"use client";

import { useState } from "react";
import useSWR from "swr";
import { useQueryState } from "nuqs";
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Coins,
  Layers,
  Activity,
  TriangleAlert,
  X,
  Check,
} from "lucide-react";
import { PageWrapper } from "@/components/PageWrapper";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LoadingContent } from "@/components/LoadingContent";
import { cn } from "@/utils";
import {
  byType,
  emptyTotals,
  offsetDay,
  sumTotals,
  typeNames,
  usageTypes,
  validDate,
  utcDate,
  type DashboardData,
  type Measure,
  type Totals,
  type UsageType,
} from "@/utils/ai-usage/metrics";
import {
  amount,
  colors,
  coverage,
  formatValue,
  measures,
  tokenDetail,
  utcClock,
  dayLabel,
} from "./display";
import { UsageTimeline, TypeDot } from "./UsageTimeline";
import { UsageBreakdown } from "./UsageBreakdown";
import { UsageLimits } from "./UsageLimits";

async function read(url: string): Promise<DashboardData> {
  const response = await fetch(url, { cache: "no-store" });
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      typeof data.error === "string" ? data.error : "Could not load usage.",
    );
  return data;
}

const icons = { calls: Activity, tokens: Layers, cost: Coins };
const metrics = ["calls", "tokens", "cost"] as const;

export function UsageDashboard() {
  const today = utcDate(Date.now());
  const [date, setDate] = useQueryState("date", { defaultValue: "" });
  const day = validDate(date) && date <= today ? date : today;
  const [measure, setMeasure] = useState<Measure>("calls");
  const [filter, setFilter] = useState<UsageType | null>(null);
  const { data, error, isValidating, mutate } = useSWR(
    `/api/user/usage?date=${day}`,
    read,
    { refreshInterval: 30_000, keepPreviousData: true },
  );
  const chooseDay = (value: string) => {
    if (validDate(value) && value <= today)
      setDate(value === today ? null : value);
  };
  const summary = byType(data?.groups ?? []);
  const totals = filter
    ? (summary.get(filter) ?? emptyTotals())
    : sumTotals(data?.groups ?? []);
  const panelCalls =
    data?.groups
      .filter(
        (r) =>
          r.type === "agents" &&
          r.feature === "Agent conversations" &&
          (!filter || filter === "agents"),
      )
      .reduce((n, g) => n + g.calls, 0) ?? 0;
  return (
    <PageWrapper className="max-w-[1450px] space-y-4 pb-8 md:px-6 xl:px-8 2xl:px-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">AI usage</h1>
          {filter && (
            <button
              className="inline-flex items-center gap-2 rounded-full border bg-card px-2.5 py-1 text-xs"
              type="button"
              onClick={() => setFilter(null)}
              aria-label={`Clear ${typeNames[filter]} filter`}
            >
              <TypeDot type={filter} />
              {typeNames[filter]}
              <X className="size-3" />
            </button>
          )}
        </div>
        <div className="flex max-w-full items-center gap-1.5">
          {day !== today && (
            <Button
              className="px-2"
              size="sm"
              variant="ghost"
              onClick={() => chooseDay(today)}
            >
              Today
            </Button>
          )}
          <div className="flex h-9 min-w-0 items-center gap-1 rounded-lg border bg-card">
            <Button
              size="iconSm"
              className="size-8 shrink-0"
              variant="ghost"
              aria-label="Previous day"
              onClick={() => chooseDay(offsetDay(day, -1))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <input
              type="date"
              aria-label="Usage date (UTC)"
              max={today}
              value={day}
              className="h-7 min-w-0 cursor-pointer rounded-md border-0 bg-transparent px-0.5 py-0 text-sm font-medium focus:ring-1 focus:ring-foreground/30 dark:[color-scheme:dark]"
              onChange={(e) => chooseDay(e.target.value)}
            />
            <span className="text-[11px] text-muted-foreground">UTC</span>
            <Button
              size="iconSm"
              className="size-8 shrink-0"
              variant="ghost"
              aria-label="Next day"
              disabled={day >= today}
              onClick={() => chooseDay(offsetDay(day, 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <Button
            size="iconSm"
            variant="outline"
            aria-label="Refresh usage"
            title={
              data
                ? `Last updated at ${utcClock(data.generatedAt)} UTC`
                : "Refresh usage"
            }
            className="size-9 shrink-0"
            onClick={() => mutate()}
            disabled={isValidating}
          >
            <RefreshCw
              className={cn("size-4", isValidating && "animate-spin")}
            />
          </Button>
        </div>
      </div>
      <LoadingContent
        loading={!data && !error}
        error={!data && error ? { error: error.message } : undefined}
      >
        {data && (
          <>
            {(error || data.warnings.length > 0) && (
              <div
                role="status"
                className="space-y-1 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
              >
                {error && (
                  <p>
                    Refresh failed. Showing {data.day}, last updated at{" "}
                    {utcClock(data.generatedAt)} UTC.
                  </p>
                )}
                {data.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {metrics.map((key) => {
                const Icon = icons[key];
                const detail =
                  key === "calls" && panelCalls
                    ? `${amount(totals.calls - panelCalls)} requests · ${amount(panelCalls)} steps`
                    : coverage(totals, key);
                return (
                  <button
                    type="button"
                    aria-pressed={measure === key}
                    key={key}
                    onClick={() => setMeasure(key)}
                    aria-label={`Show ${measures[key].toLowerCase()}`}
                    title={
                      key === "tokens"
                        ? tokenDetail(totals)
                        : `${measures[key]} · ${formatValue(totals, key)}`
                    }
                    className={cn(
                      "flex min-w-0 flex-col rounded-xl border bg-card px-3 py-3 text-left text-card-foreground hover:border-foreground/40 sm:px-4",
                      measure === key &&
                        "border-foreground/40 bg-foreground/[0.065]",
                    )}
                  >
                    <span className="flex w-full items-center justify-between gap-1 text-xs font-medium text-muted-foreground">
                      <span>{measures[key]}</span>
                      <Icon className="size-4 shrink-0" />
                    </span>
                    <span className="my-1 block w-full truncate text-xl font-semibold tabular-nums tracking-tight sm:text-2xl">
                      {formatValue(totals, key, totals[key] >= 100_000)}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {detail}
                    </span>
                  </button>
                );
              })}
              <Card className="rounded-xl px-3 py-3 shadow-none sm:px-4">
                <div className="flex w-full items-center justify-between gap-1 text-xs font-medium text-muted-foreground">
                  <span>Failures</span>
                  <TriangleAlert
                    className={cn(
                      "size-4",
                      totals.failed > 0 && "text-amber-500",
                    )}
                  />
                </div>
                <div className="my-1 text-xl font-semibold tabular-nums tracking-tight sm:text-2xl">
                  {amount(totals.failed)}
                  {totals.calls > 0 && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {((totals.failed / totals.calls) * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {amount(totals.blocked)} blocked locally
                </p>
              </Card>
            </div>
            <div className="flex min-w-0 flex-wrap gap-4">
              <UsageTimeline
                data={data}
                filter={filter}
                measure={measure}
                chooseDay={chooseDay}
              />
              <TypeList
                day={data.day}
                history={data.history}
                rows={summary}
                active={filter}
                measure={measure}
                choose={setFilter}
              />
            </div>
            {measure === "tokens" && totals.metered > 0 && (
              <TokenSummary totals={totals} />
            )}
            {measure === "cost" && (
              <p className="text-xs text-muted-foreground">
                Only reported charges are included. A dash means pricing was
                unavailable. Subscription fees and token price estimates are
                excluded.
              </p>
            )}
            {summary.has("unassigned") &&
              (!filter || filter === "unassigned") && (
                <p className="text-xs text-muted-foreground">
                  {amount(summary.get("unassigned")!.calls)} OpenRouter calls
                  have no detailed records. They count toward the day, with no
                  hourly or model attribution.
                </p>
              )}
            <UsageLimits limits={data.limits} plan={data.plan} />
            <UsageBreakdown
              data={data}
              filter={filter}
              measure={measure}
              chooseDay={chooseDay}
            />
            <details className="max-w-4xl text-xs leading-relaxed text-muted-foreground">
              <summary className="w-fit cursor-pointer font-medium hover:text-foreground">
                How usage is counted
              </summary>
              <div className="mt-2 space-y-1.5">
                <p>
                  Each request sent to a provider counts once, including retries
                  and failures. Blocked attempts use no call. A request can
                  include multiple items. Hours and days use UTC.
                </p>
                <p>
                  Agents includes actions routed through 1a2o and recorded model
                  steps in linked Codex conversations, including earlier
                  activity in those conversations. A single turn may use several
                  steps. The Codex plan limits cover the account across apps.
                </p>
                <p>
                  Input includes cached tokens. Output includes reasoning
                  tokens. Totals only include measurements returned by a
                  provider. A dash indicates missing data. Live voice counts
                  session starts.
                </p>
                <p>
                  Reported costs exclude subscription fees. Older OpenRouter
                  history may lack prices or token counts. ChatGPT and voice
                  records start when tracking is installed.
                </p>
              </div>
            </details>
          </>
        )}
      </LoadingContent>
    </PageWrapper>
  );
}

function TypeList({
  day,
  history,
  rows,
  active,
  measure,
  choose,
}: {
  day: string;
  history: DashboardData["history"];
  rows: Map<UsageType, Totals>;
  active: UsageType | null;
  measure: Measure;
  choose: (value: UsageType | null) => void;
}) {
  const types = usageTypes.filter(
    (type) =>
      ["free", "openrouter", "chatgpt", "agents"].includes(type) ||
      rows.has(type) ||
      history.some((item) => item.type === type) ||
      type === active,
  );
  const all = sumTotals([...rows.values()]);
  const alternate: Measure = measure === "cost" ? "calls" : "cost";
  const columns =
    "grid grid-cols-[minmax(0,1fr)_minmax(3.25rem,auto)_minmax(4.75rem,auto)] items-center gap-x-2";
  return (
    <Card className="flex min-w-0 flex-[1_1_21.5rem] flex-col rounded-xl p-4 shadow-none sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          By AI type{" "}
          <span className="ml-1 whitespace-nowrap text-xs font-normal text-muted-foreground">
            {dayLabel(day)}
          </span>
        </h2>
        <button
          type="button"
          onClick={() => choose(null)}
          aria-pressed={!active}
          className={cn(
            "rounded-md px-2 py-1 text-xs hover:text-foreground",
            !active
              ? "bg-foreground/[0.07] font-medium"
              : "text-muted-foreground",
          )}
        >
          All types
        </button>
      </div>
      <div
        className={cn(
          columns,
          "pb-1 text-right text-[11px] text-muted-foreground",
        )}
      >
        <span className="text-left">Provider</span>
        <span>{measures[measure]}</span>
        <span>{alternate === "cost" ? "Cost" : "Calls"}</span>
      </div>
      <div className="flex flex-1 flex-col justify-evenly">
        {types.map((type) => {
          const row = rows.get(type) ?? emptyTotals();
          const isActive = active === type;
          return (
            <button
              type="button"
              key={type}
              aria-pressed={isActive}
              onClick={() => choose(isActive ? null : type)}
              aria-label={`Filter by ${typeNames[type]}`}
              title={`${typeNames[type]} · ${amount(row.calls)} calls · ${coverage(row, "tokens")} · ${coverage(row, "cost")}`}
              className={cn(
                "relative -mx-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-foreground/[0.05] sm:text-[13px]",
                isActive && "bg-foreground/[0.07]",
              )}
            >
              <span className={cn(columns, "tabular-nums")}>
                <span className="flex min-w-0 items-center gap-2">
                  <TypeDot type={type} />
                  <span className="truncate font-medium">
                    {typeNames[type]}
                  </span>
                  {isActive && <Check className="size-3 shrink-0" />}
                </span>
                <span className="text-right">
                  {!row.calls && measure !== "calls"
                    ? "—"
                    : formatValue(row, measure, true)}
                </span>
                <span className="text-right text-muted-foreground">
                  {!row.calls && alternate === "cost"
                    ? "—"
                    : formatValue(row, alternate, true)}
                </span>
              </span>
              <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-foreground/[0.07]">
                <span
                  className="block h-full rounded-full"
                  style={{
                    backgroundColor: colors[type],
                    width: all[measure]
                      ? `${(100 * row[measure]) / all[measure]}%`
                      : "0%",
                    minWidth: row[measure] > 0 ? 2 : 0,
                  }}
                />
              </span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function TokenSummary({ totals }: { totals: Totals }) {
  return (
    <Card className="grid grid-cols-2 gap-3 rounded-xl px-4 py-3 shadow-none sm:grid-cols-4">
      {(
        [
          ["Input", totals.input],
          ["Cached input", totals.cached],
          ["Output", totals.output],
          ["Reasoning", totals.reasoning],
        ] as const
      ).map(([title, n]) => (
        <div key={title} className="text-xs text-muted-foreground">
          {title}
          <div className="mt-0.5 text-sm font-medium tabular-nums text-foreground">
            {amount(n)}
          </div>
        </div>
      ))}
    </Card>
  );
}
