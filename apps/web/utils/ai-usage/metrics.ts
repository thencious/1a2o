import type { ActionRoute } from "@/utils/ai-routing/catalog";

export type UsageType = Exclude<ActionRoute["provider"], "off"> | "unassigned";
export const typeNames: Record<UsageType, string> = {
  free: "OpenRouter Free",
  openrouter: "OpenRouter · model",
  chatgpt: "ChatGPT",
  agents: "Agents",
  codex: "Codex",
  "openai-audio": "OpenAI voice",
  "groq-audio": "Groq voice",
  unassigned: "OpenRouter · unassigned",
};
export const usageTypes = Object.keys(typeNames) as UsageType[];
export type Measure = "calls" | "tokens" | "cost";
export type Totals = {
  calls: number;
  failed: number;
  blocked: number;
  items: number;
  tokens: number;
  input: number;
  output: number;
  cached: number;
  reasoning: number;
  metered: number;
  cost: number;
  priced: number;
};
export type Daily = Totals & { type: UsageType; day: string };
export type Observation = Totals & {
  type: UsageType;
  feature: string;
  model: string;
};
export type Attempt = {
  at: number;
  type: UsageType;
  model: string;
  requested: string | null;
  feature: string;
  outcome: string;
  status: number | null;
  counted: number;
  items: number | null;
  duration: number | null;
  cost: number | null;
  tokens: number | null;
  input: number | null;
  output: number | null;
  cached: number | null;
  reasoning: number | null;
  error: string | null;
};
export type PlanWindow = { minutes: number; used: number; resetsAt: number };
export type PlanUsage = { at: number; windows: PlanWindow[] };
export type DashboardData = {
  day: string;
  generatedAt: number;
  limits: {
    perDay: number;
    perMinute: number;
    dailyUsed: number;
    backfillUsed: number;
    backfillLimit: number;
    nextResetAt: string;
  } | null;
  plan: PlanUsage | null;
  warnings: string[];
  history: Daily[];
  groups: Observation[];
  hourly: (Totals & { type: UsageType; hour: number })[];
  recent: Attempt[];
};
export function emptyTotals(): Totals {
  return {
    calls: 0,
    failed: 0,
    blocked: 0,
    items: 0,
    tokens: 0,
    input: 0,
    output: 0,
    cached: 0,
    reasoning: 0,
    metered: 0,
    cost: 0,
    priced: 0,
  };
}
const fields = Object.keys(emptyTotals()) as (keyof Totals)[];
export function addTotals(target: Totals, row: Totals) {
  for (const key of fields) target[key] += row[key];
  return target;
}
export function sumTotals(rows: Totals[]) {
  return rows.reduce(addTotals, emptyTotals());
}
export function known(row: Totals, measure: Measure) {
  if (measure === "calls") return row.calls;
  return measure === "tokens" ? row.metered : row.priced;
}
export function utcDate(value: number) {
  return new Date(value).toISOString().slice(0, 10);
}
export function validDate(day: string) {
  const at = Date.parse(`${day}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(at) &&
    utcDate(at) === day
  );
}
export function offsetDay(day: string, offset: number) {
  return utcDate(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000);
}
export function byType<T extends Totals & { type: UsageType }>(rows: T[]) {
  const totals = new Map<UsageType, Totals>();
  for (const row of rows)
    totals.set(row.type, addTotals(totals.get(row.type) ?? emptyTotals(), row));
  return totals;
}
export function breakdown(
  rows: Observation[],
  column: "feature" | "model",
  measure: Measure,
) {
  const groups = new Map<string, Observation[]>();
  for (const row of rows) {
    const name = row[column];
    const group = groups.get(name) ?? [];
    group.push(row);
    groups.set(name, group);
  }
  return Array.from(groups, ([name, group]) => ({
    name,
    totals: sumTotals(group),
    types: byType(group),
  })).sort(
    (a, b) =>
      b.totals[measure] - a.totals[measure] ||
      b.totals.calls - a.totals.calls ||
      a.name.localeCompare(b.name),
  );
}

export function chartBins(
  data: Pick<DashboardData, "day" | "history" | "hourly">,
  range: 1 | 7 | 30,
  filter: UsageType | null,
) {
  const rows = range === 1 ? data.hourly : data.history;
  const bins = new Map<string, (Daily | DashboardData["hourly"][number])[]>();
  for (const row of rows) {
    if (filter && row.type !== filter) continue;
    const key = "hour" in row ? String(row.hour) : row.day;
    const list = bins.get(key) ?? [];
    list.push(row);
    bins.set(key, list);
  }
  return Array.from({ length: range === 1 ? 24 : range }, (_, i) => {
    const key = range === 1 ? String(i) : offsetDay(data.day, i - range + 1);
    const group = bins.get(key) ?? [];
    return { key, totals: sumTotals(group), types: byType(group) };
  });
}
