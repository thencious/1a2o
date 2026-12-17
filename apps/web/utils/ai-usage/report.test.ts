import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { openLedger, routerType, type Ledger } from "./ledger.mjs";
import { combineSources, readSource } from "./report";
import {
  sumTotals,
  byType,
  chartBins,
  breakdown,
  validDate,
  offsetDay,
} from "./metrics";

const opened: Ledger[] = [];
function source() {
  const ledger = openLedger(":memory:");
  opened.push(ledger);
  return ledger;
}
afterEach(() => {
  for (const ledger of opened.splice(0)) ledger.close();
});
const day = "2026-12-15";
const at = Date.parse(`${day}T00:00:00Z`);
describe("AI type report", () => {
  it("separates routed requests from OpenRouter quota, retains missing prices and reconciles imported totals exactly once", () => {
    const router = source();
    router.db.exec(
      "CREATE TABLE daily(day TEXT,used INTEGER,backfill_used INTEGER); INSERT INTO daily VALUES('2026-12-15',7,3),('2026-12-13',4,0)",
    );
    const bill = router.start(
      {
        type: "openrouter",
        feature: "Messages classification",
        model: "example/paid",
        items: 10,
      },
      at,
    );
    router.finish(bill, "succeeded", 200, 41, {
      cost: 0.003,
      input: 10,
      output: 6,
      total: 16,
      model: "actual/model",
      cached: 3,
      reasoning: 1,
    });
    const free = router.start(
      {
        type: "free",
        feature: "Old email tagging",
        model: "openrouter/free",
        items: 8,
      },
      at + 1,
    );
    router.finish(free, "succeeded", 200, 18, { cost: 0, total: 14 });
    router.start(
      {
        type: "free",
        feature: "Messages classification",
        model: "a:free",
        items: 5,
        counted: false,
        status: 429,
        outcome: "blocked",
      },
      at + 2,
    );
    const local = source();
    const assistant = local.start(
      {
        type: "chatgpt",
        feature: "Messages classification",
        model: "gpt",
        items: 6,
      },
      at + 3,
    );
    local.finish(assistant, "succeeded", 200, 20, {
      input: 123,
      output: 30,
      total: 153,
      cached: 55,
      reasoning: 3,
    });
    const next = local.start(
      { type: "agents", feature: "Agent conversations", model: "Codex" },
      at + 86_399_999,
    );
    local.finish(next, "recorded", null, null, { total: 67 });
    local.start(
      {
        type: "openai-audio",
        feature: "Live voice",
        model: "realtime",
        outcome: "failed",
      },
      at + 4,
    );
    local.start(
      {
        type: "groq-audio",
        feature: "Voice dictation",
        model: "speech",
        outcome: "failed",
      },
      at + 86_400_000,
    );
    const report = {
      day,
      ...combineSources([
        readSource(router.db, day, true),
        readSource(local.db, day),
      ]),
    };
    const totals = sumTotals(report.groups);
    expect(totals).toEqual(
      sumTotals(report.history.filter((r) => r.day === day)),
    );
    expect(totals).toMatchObject({
      calls: 10,
      failed: 1,
      blocked: 1,
      tokens: 250,
      items: 24,
      cost: 0.003,
      priced: 2,
      metered: 4,
      cached: 58,
      reasoning: 4,
    });
    const types = byType(report.groups);
    expect(types.get("unassigned")?.calls).toBe(5);
    expect(types.get("free")?.calls).toBe(1);
    expect(types.get("chatgpt")).toMatchObject({
      calls: 1,
      priced: 0,
      cost: 0,
    });
    expect(types.get("groq-audio")).toBeUndefined();
    expect(report.recent.find((r) => r.type === "openrouter")).toMatchObject({
      model: "actual/model",
      requested: "example/paid",
      status: 200,
    });
    expect(
      breakdown(report.groups, "feature", "calls").find(
        (r) => r.name === "Old email tagging",
      )?.totals.calls,
    ).toBe(3);
    const days = chartBins(report, 7, null);
    expect(days.map((b) => b.totals.calls)).toEqual([0, 0, 0, 0, 4, 0, 10]);
    expect(chartBins(report, 30, "agents").at(-1)?.totals.tokens).toBe(67);
    const hours = chartBins(report, 1, null);
    expect(hours[23].totals.calls).toBe(1);
    expect(hours[0].totals).toMatchObject({ blocked: 1, items: 24, calls: 4 });
  });
  it("can read the original ledger before a gateway restart, without assuming that unknown spend is zero", () => {
    const legacy = new DatabaseSync(":memory:");
    try {
      legacy.exec(
        "CREATE TABLE usage_events(id INTEGER PRIMARY KEY,at INTEGER,model TEXT,feature TEXT,counted INTEGER,outcome TEXT,status INTEGER,items INTEGER,duration_ms INTEGER);",
      );
      legacy
        .prepare(
          "INSERT INTO usage_events VALUES(1,?,'example:free','Classify',1,'succeeded',200,2,5)",
        )
        .run(at);
      const data = readSource(legacy, day, true);
      expect(data.attempts[0]).toMatchObject({
        type: "free",
        tokens: null,
        cost: null,
      });
      expect(data.history[0]).toMatchObject({
        calls: 1,
        metered: 0,
        priced: 0,
      });
    } finally {
      legacy.close();
    }
  });
  it("retains type-specific logs even if another type filled the latest 100 events", () => {
    const db = source();
    db.start({ type: "agents", feature: "Summary", model: "Codex" }, at);
    for (let i = 1; i <= 125; i++)
      db.start(
        { type: "free", feature: "Review", model: "openrouter/free" },
        at + i,
      );
    const { groups, recent } = combineSources([readSource(db.db, day)]);
    expect(sumTotals(groups).calls).toBe(126);
    expect(recent).toHaveLength(101);
    expect(recent.at(-1)?.type).toBe("agents");
  });
  it("distinguishes an explicit model from the free route even when it happens to be a free model", () => {
    expect(routerType("vendor/free:free", true)).toBe("openrouter");
    expect(routerType("vendor/free:free")).toBe("free");
    expect(routerType("openrouter/free")).toBe("free");
    expect(routerType("priced")).toBe("openrouter");
  });
  it("uses UTC calendar dates across leap days and year boundaries", () => {
    expect(validDate("2026-02-30")).toBe(false);
    expect(validDate("2026-01-01T00:00:00Z")).toBe(false);
    expect(offsetDay("2028-03-01", -1)).toBe("2028-02-29");
    expect(offsetDay("2026-12-31", 1)).toBe("2027-01-01");
  });
});
