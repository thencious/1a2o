import type { DatabaseSync } from "node:sqlite";
import {
  emptyTotals,
  addTotals,
  type Daily,
  type Observation,
  type Attempt,
  type DashboardData,
  type UsageType,
} from "./metrics";

type SourceData = {
  history: Daily[];
  attempts: Attempt[];
  legacy: Observation[];
};

// Both databases use this selection. Legacy quota counters may exceed the
// number of stored events. Reconcile that difference only inside OpenRouter.
export function readSource(
  db: DatabaseSync,
  day: string,
  router = false,
): SourceData {
  const start = Date.parse(`${day}T00:00:00Z`);
  const fields = new Set(
    db
      .prepare("PRAGMA table_info(usage_events)")
      .all()
      .map((row) => row.name),
  );
  const column = (key: string) => (fields.has(key) ? key : "NULL");
  const inferred = `CASE WHEN model='openrouter/free' OR model LIKE '%:free' THEN 'free' ELSE 'openrouter' END`;
  const source = `SELECT at,feature,coalesce(${column("ai_type")},${inferred}) AS type,
     coalesce(${column("resolved_model")},model) AS model, coalesce(${column("requested_model")},model) AS requested,
     counted,outcome,status,items,duration_ms as duration,${column("error_category")} AS error,
     ${column("total_tokens")} AS tokens,${column("input_tokens")} AS input,${column("output_tokens")} AS output,
     ${column("cached_tokens")} AS cached,${column("reasoning_tokens")} AS reasoning,
     ${column("cost")} AS cost
     FROM usage_events`;
  const history: Daily[] = [];
  const attempts: Attempt[] = [];
  const legacy: Observation[] = [];
  db.exec("BEGIN");
  try {
    if (fields.size) {
      const daily = db
        .prepare(`SELECT strftime('%Y-%m-%d',at/1000,'unixepoch') AS day,type,
        SUM(counted) AS calls,SUM(counted=1 AND outcome='failed') AS failed,
        SUM(counted=0) AS blocked,coalesce(SUM(items*counted),0) AS items,coalesce(SUM(tokens),0) AS tokens,
        coalesce(SUM(input),0) AS input,coalesce(SUM(output),0) AS output,coalesce(SUM(cached),0) AS cached,
        coalesce(SUM(reasoning),0) AS reasoning,COUNT(tokens) AS metered,coalesce(SUM(cost),0) AS cost,COUNT(cost) AS priced
        FROM (${source}) GROUP BY day,type ORDER BY day DESC`)
        .all();
      for (const row of daily) history.push(row as Daily);
      const details = db
        .prepare(`${source} WHERE at>=? AND at<? ORDER BY at DESC,id DESC`)
        .all(start, start + 86_400_000);
      for (const row of details) attempts.push(row as Attempt);
    }
    if (router) {
      const days = new Map<string, number>();
      for (const row of history)
        days.set(row.day, (days.get(row.day) ?? 0) + row.calls);
      const columns = db.prepare("PRAGMA table_info(daily)").all();
      if (columns.length) {
        const backfill = columns.some((c) => c.name === "backfill_used")
          ? "backfill_used"
          : "0";
        for (const row of db
          .prepare(`SELECT day,used,${backfill} AS backfill FROM daily`)
          .all()) {
          const date = String(row.day);
          const extra = Number(row.used) - (days.get(date) ?? 0);
          if (extra <= 0) continue;
          const missing = {
            ...emptyTotals(),
            type: "unassigned" as const,
            calls: extra,
          };
          history.push({ ...missing, day: date });
          if (date !== day) continue;
          const known = attempts.filter(
            (a) => a.counted && a.feature === "Old email tagging",
          ).length;
          const older = Math.min(
            extra,
            Math.max(0, Number(row.backfill) - known),
          );
          if (older)
            legacy.push({
              ...missing,
              calls: older,
              feature: "Old email tagging",
              model: "Unassigned",
            });
          if (older < extra)
            legacy.push({
              ...missing,
              calls: extra - older,
              feature: "Unattributed requests",
              model: "Unassigned",
            });
        }
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { history, attempts, legacy };
}

export function combineSources(
  sources: SourceData[],
): Pick<DashboardData, "history" | "groups" | "hourly" | "recent"> {
  const groups = new Map<string, Observation>();
  const hourly = new Map<string, DashboardData["hourly"][number]>();
  const recent: Attempt[] = [];
  const logged = new Map<UsageType, number>();
  const attempts = sources
    .flatMap((source) => source.attempts)
    .sort((a, b) => b.at - a.at);
  for (const entry of attempts) {
    const { feature, model, type } = entry;
    const hour = new Date(entry.at).getUTCHours();
    const totals = {
      calls: entry.counted,
      failed: Number(entry.counted && entry.outcome === "failed"),
      blocked: Number(!entry.counted),
      items: entry.counted ? (entry.items ?? 0) : 0,
      tokens: entry.tokens ?? 0,
      input: entry.input ?? 0,
      output: entry.output ?? 0,
      cached: entry.cached ?? 0,
      reasoning: entry.reasoning ?? 0,
      metered: Number(entry.tokens != null),
      cost: entry.cost ?? 0,
      priced: Number(entry.cost != null),
    };
    const groupKey = JSON.stringify([feature, model, type]);
    const group = groups.get(groupKey) ?? {
      feature,
      model,
      type,
      ...emptyTotals(),
    };
    addTotals(group, totals);
    groups.set(groupKey, group);
    const interval = `${type}-${hour}`;
    const bucket = hourly.get(interval) ?? { type, hour, ...emptyTotals() };
    addTotals(bucket, totals);
    hourly.set(interval, bucket);
    const count = logged.get(type) ?? 0;
    if (count < 100) {
      recent.push(entry);
      logged.set(type, count + 1);
    }
  }
  return {
    history: sources
      .flatMap((s) => s.history)
      .sort((a, b) => b.day.localeCompare(a.day)),
    groups: [...groups.values(), ...sources.flatMap((s) => s.legacy)],
    hourly: [...hourly.values()],
    recent,
  };
}
