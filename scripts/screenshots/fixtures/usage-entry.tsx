import { createRoot } from "react-dom/client";
import { UsageDashboard } from "../../../apps/web/app/(app)/[emailAccountId]/usage/UsageDashboard";
import {
  emptyTotals,
  offsetDay,
  utcDate,
  type UsageType,
  type DashboardData,
} from "../../../apps/web/utils/ai-usage/metrics";

const now = Date.now();
const today = utcDate(now);
const examples: [UsageType, string, string, number, number, number | null][] = [
  ["free", "Old email tagging", "openrouter/free", 62, 620, 0],
  ["free", "Messages classification", "openrouter/free", 9, 88, 0],
  ["free", "Choose rule", "openrouter/free", 36, 36, 0],
  ["chatgpt", "Messages /draft reply", "gpt-5", 32, 0, null],
  ["chatgpt", "assistant-chat", "gpt-5", 25, 0, null],
  ["openrouter", "Draft reply", "anthropic/claude-sonnet-4", 21, 0, 0.0369],
  [
    "openrouter",
    "Messages classification",
    "anthropic/claude-sonnet-4",
    17,
    165,
    0.00163,
  ],
  ["agents", "Agent conversations", "gpt-5-codex", 46, 0, null],
  ["agents", "Todo deadline and work estimate", "gpt-5-codex", 14, 0, null],
  ["openai-audio", "Voice dictation", "gpt-4o-mini-transcribe", 7, 0, null],
];
window.fetch = async (input) => {
  const day =
    new URL(String(input), "http://fixture").searchParams.get("date") || today;
  const data: DashboardData = {
    day,
    generatedAt: now,
    limits: {
      perDay: 1000,
      perMinute: 20,
      dailyUsed: 145,
      backfillLimit: 500,
      backfillUsed: 62,
      nextResetAt: offsetDay(today, 1) + "T00:00:00Z",
    },
    plan: {
      at: now,
      windows: [
        { minutes: 300, used: 43, resetsAt: now + 7200000 },
        { minutes: 10080, used: 68, resetsAt: now + 205200000 },
      ],
    },
    warnings: [],
    groups: [],
    history: [],
    hourly: [],
    recent: [],
  };
  for (let i = 0; i < 42; i++) {
    const date = offsetDay(today, -i);
    examples.forEach(([type, feature, model, base, items, price], n) => {
      const calls = i
        ? Math.max(
            1,
            Math.round(base * (0.22 + (((i + 3) * (n + 7) * 13) % 122) / 100)),
          )
        : base;
      const input = calls * (n + 1) * 258;
      const output = calls * 80;
      const row = {
        ...emptyTotals(),
        type,
        feature,
        model,
        calls,
        items,
        failed: n === 5 ? 2 : 0,
        blocked: n === 1 ? 3 : 0,
        tokens: input + output,
        input,
        output,
        cached: Math.round(input * 0.47),
        reasoning: 0,
        metered: calls,
        cost: price === null ? 0 : price * calls,
        priced: price === null ? 0 : calls,
      };
      data.history.push({ ...row, day: date });
      if (date !== day) return;
      data.groups.push(row);
      data.hourly.push({ ...row, hour: 8 + n });
      data.recent.unshift({
        at: Date.parse(day + "T00:00:00Z") + (8 + n) * 3600000,
        type,
        feature,
        model,
        requested: null,
        counted: 1,
        items: items ? 10 : null,
        duration: 240 + n * 101,
        status: row.failed ? 503 : 200,
        outcome: row.failed ? "failed" : "succeeded",
        tokens: row.tokens / calls,
        input: input / calls,
        output: output / calls,
        cached: null,
        reasoning: null,
        cost: price,
        error: row.failed ? "provider_unavailable" : null,
      });
    });
  }
  return Response.json(data);
};
createRoot(document.getElementById("root")!).render(<UsageDashboard />);
