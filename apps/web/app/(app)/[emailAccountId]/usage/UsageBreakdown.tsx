"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { cn } from "@/utils";
import { actions } from "@/utils/ai-routing/catalog";
import {
  breakdown,
  byType,
  sumTotals,
  known,
  typeNames,
  type UsageType,
  type Measure,
  type DashboardData,
  type Totals,
  type Attempt,
} from "@/utils/ai-usage/metrics";
import { Segments, TypeDot } from "./UsageTimeline";
import {
  amount,
  coverage,
  dayLabel,
  dollars,
  formatValue,
  tokenDetail,
} from "./display";

function featureLabel(name: string) {
  return /^[a-z]+(?:-[a-z]+)+$/.test(name) ? (actions.get(name) ?? name) : name;
}

const views = {
  feature: "Features",
  model: "Models",
  requests: "Request log",
  history: "All dates",
};
type View = keyof typeof views;
const tabs = Object.keys(views) as View[];

export function UsageBreakdown({
  data,
  filter,
  measure,
  chooseDay,
}: {
  data: DashboardData;
  filter: UsageType | null;
  measure: Measure;
  chooseDay: (day: string) => void;
}) {
  const [view, setView] = useState<View>("feature");
  const [search, setSearch] = useState("");
  const [outcome, setOutcome] = useState("all");
  const query = search.trim().toLowerCase();
  const matches = (...names: string[]) =>
    !query || names.some((name) => name.toLowerCase().includes(query));
  const selected = (r: { type: UsageType }) =>
    filter === null || r.type === filter;
  const groups = breakdown(
    data.groups.filter(selected),
    view === "model" ? "model" : "feature",
    measure,
  );
  const rows = groups.filter((row) =>
    matches(row.name, view === "feature" ? (actions.get(row.name) ?? "") : ""),
  );
  const days = new Map<string, DashboardData["history"]>();
  for (const row of data.history.filter(selected)) {
    const list = days.get(row.day) ?? [];
    list.push(row);
    days.set(row.day, list);
  }
  const dates = Array.from(days, ([day, group]) => ({
    day,
    types: byType(group),
    totals: sumTotals(group),
  }));
  const recent = data.recent.filter(selected).slice(0, 100);
  const requests = recent.filter(
    (row) =>
      (outcome === "all" || row.outcome === outcome) &&
      matches(
        row.feature,
        row.model,
        row.error ?? "",
        typeNames[row.type],
        actions.get(row.feature) ?? "",
      ),
  );
  const comparingDates = view === "history";
  const max = Math.max(
    0,
    ...(comparingDates ? dates : groups).map((row) => row.totals[measure]),
  );
  const length =
    view === "requests"
      ? requests.length
      : comparingDates
        ? dates.length
        : rows.length;
  return (
    <Card className="min-w-0 overflow-hidden rounded-xl shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4">
        <div
          role="group"
          aria-label="Usage details"
          className="flex max-w-full gap-0.5 overflow-x-auto"
        >
          {tabs.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={v === view}
              onClick={() => {
                setView(v);
                setSearch("");
              }}
              className={cn(
                "shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground sm:text-sm",
                v === view && "bg-foreground/[0.07] text-foreground",
              )}
            >
              {views[v]}
            </button>
          ))}
        </div>
        {!comparingDates && (
          <div className="flex min-w-0 max-w-full items-center gap-2">
            {view === "requests" && (
              <select
                aria-label="Outcome filter"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                className="h-8 rounded-lg border border-input bg-background py-0 pl-2 pr-8 text-xs focus:ring-1"
              >
                <option value="all">All results</option>
                {[
                  ...new Set([
                    ...recent.map((r) => r.outcome),
                    ...(outcome === "all" ? [] : [outcome]),
                  ]),
                ].map((v) => (
                  <option key={v} value={v}>
                    {status(v)}
                  </option>
                ))}
              </select>
            )}
            <label className="flex h-8 min-w-0 max-w-48 items-center gap-1.5 rounded-lg border bg-background/70 px-2 text-xs text-muted-foreground focus-within:border-foreground/40">
              <Search className="size-3.5 shrink-0" />
              <input
                type="search"
                className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-xs text-foreground outline-none ring-0 placeholder:text-muted-foreground focus:ring-0"
                aria-label="Search usage"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  view === "requests"
                    ? "Search requests"
                    : `Search ${views[view].toLowerCase()}`
                }
              />
            </label>
          </div>
        )}
      </div>
      <Table
        containerClassName="max-h-[30rem]"
        className="text-xs tabular-nums [&_td]:px-3 [&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 [&_td:not(:first-child)]:whitespace-nowrap [&_th]:whitespace-nowrap [&_th]:px-3 [&_th]:text-xs [&_th:first-child]:pl-5 [&_th:last-child]:pr-5"
      >
        <TableHeader sticky>
          {view === "requests" ? (
            <TableRow>
              {[
                "Time (UTC)",
                "AI type",
                "Feature",
                "Model",
                "Tokens",
                "Cost",
                "Items",
                "Duration",
                "Outcome",
              ].map((heading, i) => (
                <TableHead
                  className={i >= 4 && i < 8 ? "text-right" : ""}
                  key={heading}
                >
                  {heading}
                </TableHead>
              ))}
            </TableRow>
          ) : (
            <TableRow>
              <TableHead>
                {comparingDates
                  ? "UTC date"
                  : view === "model"
                    ? "Model"
                    : "Feature"}
              </TableHead>
              <TableHead className="min-w-32">
                {measure === "cost"
                  ? "Cost"
                  : measure === "tokens"
                    ? "Tokens"
                    : "Calls"}{" "}
                by type
              </TableHead>
              {["Calls", "Tokens", "Cost", "Items", "Failed", "Blocked"].map(
                (heading) => (
                  <TableHead className="text-right" key={heading}>
                    {heading}
                  </TableHead>
                ),
              )}
            </TableRow>
          )}
        </TableHeader>
        <TableBody>
          {view === "requests"
            ? requests.map((row, i) => (
                <RequestRow key={`${row.at}-${i}`} row={row} />
              ))
            : comparingDates
              ? dates.map((r) => (
                  <TableRow
                    key={r.day}
                    className={r.day === data.day ? "bg-foreground/[0.04]" : ""}
                  >
                    <TableCell>
                      <button
                        type="button"
                        className="whitespace-nowrap font-medium hover:underline"
                        onClick={() => {
                          chooseDay(r.day);
                          setView("feature");
                        }}
                      >
                        {dayLabel(r.day, true)}
                      </button>
                    </TableCell>
                    <CountCells {...r} max={max} measure={measure} />
                  </TableRow>
                ))
              : rows.map((r) => (
                  <TableRow key={r.name}>
                    <TableCell
                      className="min-w-40 max-w-[24rem] break-words font-medium"
                      title={
                        view === "feature"
                          ? (actions.get(r.name) ?? r.name)
                          : r.name
                      }
                    >
                      {view === "feature" ? featureLabel(r.name) : r.name}
                    </TableCell>
                    <CountCells {...r} max={max} measure={measure} />
                  </TableRow>
                ))}
          {!length && (
            <TableRow>
              <TableCell
                className="h-24 text-center text-muted-foreground"
                colSpan={view === "requests" ? 9 : 8}
              >
                {query || (view === "requests" && outcome !== "all")
                  ? "No matching records."
                  : "No recorded activity for this selection."}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {view !== "requests" &&
        (comparingDates ? dates : rows).some(
          ({ totals: r }) =>
            (r.priced > 0 && r.priced < r.calls) ||
            (r.metered > 0 && r.metered < r.calls),
        ) && (
          <p className="border-t px-5 py-2 text-xs text-muted-foreground">
            * Only some calls reported this measurement. Hover over a total to
            see coverage.
          </p>
        )}
      {view === "requests" && !!recent.length && (
        <div className="border-t px-5 py-2 text-xs text-muted-foreground">
          Showing {requests.length} of the latest {recent.length} records ·{" "}
          {dayLabel(data.day, true)} UTC
        </div>
      )}
    </Card>
  );
}

function CountCells({
  types,
  totals,
  measure,
  max,
}: {
  types: Map<UsageType, Totals>;
  totals: Totals;
  measure: Measure;
  max: number;
}) {
  return (
    <>
      <TableCell className="w-[22%]">
        <Segments types={types} max={max} measure={measure} />
      </TableCell>
      {(["calls", "tokens", "cost"] as const).map((key) => {
        const partial =
          known(totals, key) > 0 && known(totals, key) < totals.calls;
        return (
          <TableCell
            key={key}
            className={cn(
              "text-right",
              key === measure ? "font-semibold" : "text-muted-foreground",
            )}
            title={
              key === "tokens"
                ? `${coverage(totals, key)} · ${tokenDetail(totals)}`
                : coverage(totals, key)
            }
          >
            {formatValue(totals, key)}
            {partial && (
              <sup
                className="ml-0.5 text-muted-foreground"
                title="Partial data"
              >
                *
              </sup>
            )}
          </TableCell>
        );
      })}
      <TableCell className="text-right text-muted-foreground">
        {totals.items ? amount(totals.items) : "—"}
      </TableCell>
      <TableCell
        className={cn(
          "text-right text-muted-foreground",
          totals.failed && "text-amber-600 dark:text-amber-300",
        )}
      >
        {amount(totals.failed)}
      </TableCell>
      <TableCell className="text-right text-muted-foreground">
        {amount(totals.blocked)}
      </TableCell>
    </>
  );
}
function RequestRow({ row }: { row: Attempt }) {
  const duration =
    row.duration == null
      ? "—"
      : row.duration < 1000
        ? `${row.duration} ms`
        : `${(row.duration / 1000).toFixed(1)} s`;
  const model =
    row.requested && row.requested !== row.model
      ? `${row.model} · Requested ${row.requested}`
      : row.model;
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap text-muted-foreground">
        {new Date(row.at).toISOString().slice(11, 19)}
      </TableCell>
      <TableCell>
        <span className="inline-flex items-center gap-1.5">
          <TypeDot type={row.type} />
          {typeNames[row.type]}
        </span>
      </TableCell>
      <TableCell title={actions.get(row.feature) ?? row.feature}>
        {featureLabel(row.feature)}
      </TableCell>
      <TableCell className="max-w-60 truncate" title={model}>
        {row.model}
      </TableCell>
      <TableCell
        className="text-right"
        title={
          row.tokens == null
            ? "No token counts"
            : `${amount(row.input ?? 0)} in · ${amount(row.cached ?? 0)} cached · ${amount(row.output ?? 0)} out`
        }
      >
        {row.tokens == null ? "—" : amount(row.tokens)}
      </TableCell>
      <TableCell className="text-right">
        {row.cost == null ? "—" : dollars(row.cost)}
      </TableCell>
      <TableCell className="text-right">{row.items ?? "—"}</TableCell>
      <TableCell className="text-right text-muted-foreground">
        {duration}
      </TableCell>
      <TableCell
        title={row.error?.replaceAll("_", " ") ?? undefined}
        className={cn(
          "capitalize",
          row.outcome === "failed" && "text-amber-600 dark:text-amber-300",
          !row.counted && "text-muted-foreground",
        )}
      >
        {status(row.outcome)}
        {row.status && row.status >= 400 ? ` · ${row.status}` : ""}
      </TableCell>
    </TableRow>
  );
}

function status(name: string) {
  return name === "recorded"
    ? "Model step"
    : name[0].toUpperCase() + name.slice(1);
}
