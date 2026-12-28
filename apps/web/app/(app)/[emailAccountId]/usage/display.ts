import {
  known,
  type Totals,
  type Measure,
  type UsageType,
} from "@/utils/ai-usage/metrics";

export const colors: Record<UsageType, string> = {
  free: "#68a9f9",
  openrouter: "#bc92fa",
  chatgpt: "#44c9a0",
  agents: "#f2ae59",
  codex: "#9bbaea",
  "openai-audio": "#f383a8",
  "groq-audio": "#5ecad4",
  unassigned: "#969da9",
};
export const measures: Record<Measure, string> = {
  calls: "Calls",
  tokens: "Tokens",
  cost: "Reported cost",
};
const numbers = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
export function amount(n: number, short = false) {
  return short && n >= 1000 ? compact.format(n) : numbers.format(n);
}
export function dollars(n: number) {
  if (n > 0 && n < 0.000_001) return "<$0.000001";
  return (
    "$" +
    n.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: n < 0.01 ? 6 : n < 1 ? 4 : 2,
    })
  );
}
export function formatValue(row: Totals, measure: Measure, short = false) {
  if (row.calls > 0 && known(row, measure) === 0) return "—";
  return measure === "cost" ? dollars(row.cost) : amount(row[measure], short);
}
export function coverage(row: Totals, measure: Measure) {
  if (!row.calls) return "No calls";
  if (measure === "calls") return `${amount(row.items)} items submitted`;
  const n = known(row, measure);
  if (!n) return measure === "cost" ? "No price reported" : "No token data";
  return `${amount(n)} of ${amount(row.calls)} calls ${measure === "cost" ? "priced" : "metered"}`;
}
export function tokenDetail(row: Totals) {
  if (!row.metered) return "Token counts unavailable";
  return `${amount(row.input)} input (${amount(row.cached)} cached) · ${amount(row.output)} output (${amount(row.reasoning)} reasoning)`;
}
export function dayLabel(day: string, full = false) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(full && { year: "numeric" }),
  });
}
export function utcClock(at: number) {
  return new Date(at).toISOString().slice(11, 16);
}
