import "server-only";
import { createScopedLogger } from "@/utils/logger";
import type { Observed } from "./events";
import { actionWindow } from "./event-queue";
import { conversationContext, mailMatchHistory } from "./context";
import { matchLocalRules } from "./match-batch";
import { matchHistorySize, matchContext } from "./prompt-scope";
import { runPromptSteps } from "./prepare";
import { selectRuleActions } from "./rule-labels";
import { triggerDomain, type Workflow } from "./workspace";
import {
  hashId,
  rememberDecisions,
  type previousDecisions,
} from "./workspace-store";

type DecisionStore = Awaited<ReturnType<typeof previousDecisions>>;
const logger = createScopedLogger("rule-match");

async function batchItem(
  userId: string,
  { item, synced, evidence }: Observed,
  index: number,
  window: boolean,
  liveSource?: Workflow["trigger"],
) {
  let text = window ? (evidence?.context ?? synced?.context) : undefined;
  if (
    window &&
    text === undefined &&
    liveSource === "messages.received" &&
    item.chatId &&
    (!synced || synced.live)
  ) {
    const entries = await conversationContext(
      userId,
      item.conversationId ?? item.chatId,
      {
        scope: "lines",
        historyLimit: matchHistorySize,
        before: item.contextTime ?? item.time,
      },
    );
    text =
      entries
        .map(
          (m) => `${m.outgoing ? "You" : m.sender}: ${m.text.slice(0, 1000)}`,
        )
        .join("\n") || item.text;
  }
  if (window && text === undefined && liveSource?.startsWith("mail.")) {
    const previousNewestFirst = await mailMatchHistory(userId, item, logger);
    text = {
      mailbox: item.account,
      current: {
        from: item.email ?? item.sender,
        subject: item.title,
        content: item.text.slice(0, 3000),
      },
      previousNewestFirst,
    };
  }
  return {
    id: String(index),
    title: item.title,
    text: text ?? item.text,
    version: item.start ?? "",
    account: item.account,
    network: item.network,
    sender: item.sender,
    email: item.email,
    timing: item.timing,
    labels: item.labels,
    direction: item.direction,
    start: item.start,
    end: item.end,
    timezone: item.timezone,
    now: item.now,
  };
}

// Batch only conditions sharing the same event context. Contextual checks
// can be separate requests, but they take part in the same ordered vote.
export async function matchConditions(
  userId: string,
  rules: Workflow[],
  page: Observed[],
  state:
    | { mode: "preview" }
    | {
        mode: "live";
        identities: Map<Observed, string>;
        saved?: DecisionStore;
      },
  now = Date.now(),
) {
  const domain = triggerDomain(rules[0].trigger);
  const batches = { window: [] as Workflow[], current: [] as Workflow[] };
  const individual: Workflow[] = [];
  const certain: string[] = [];
  for (const rule of rules) {
    if (
      !rule.prompt?.trim() ||
      !rule.promptSteps?.includes("match") ||
      page[0].evidence?.matched?.includes(rule.id)
    )
      certain.push(rule.id);
    else {
      const context = matchContext(domain, rule);
      if (context === "live" || !rule.matchPolicy) individual.push(rule);
      else batches[context].push(rule);
    }
  }
  const evaluated = [...batches.window, ...batches.current, ...individual];
  const rows = page.map((event) => {
    const key = state.mode === "live" ? state.identities.get(event) : undefined;
    const saved = state.mode === "live" ? state.saved : undefined;
    const answers = new Map<string, boolean>();
    for (const id of certain) answers.set(id, true);
    if (key && saved) {
      for (const rule of evaluated) {
        const prior = saved[hashId(key, rule.id)];
        if (Array.isArray(prior)) answers.set(rule.id, prior.includes(rule.id));
      }
    }
    return { event, key, answers, errors: [] as unknown[] };
  });
  for (const [key, batch] of Object.entries(batches)) {
    const needed = rows.filter((row) =>
      batch.some((r) => !row.answers.has(r.id)),
    );
    if (needed.length) {
      // Load a missing thread once per item, never once per matching rule.
      // A provider outage for one row must not change its context or block peers.
      const prepared = await Promise.all(
        needed.map(async (row, index) => {
          try {
            const item = await batchItem(
              userId,
              row.event,
              index,
              key === "window",
              state.mode === "live" ? row.event.trigger : undefined,
            );
            return { row, item };
          } catch (error) {
            row.errors.push(error);
            return;
          }
        }),
      );
      const ready = prepared.filter((entry) => entry !== undefined);
      if (!ready.length) continue;
      try {
        const results = await matchLocalRules(
          domain,
          batch.map((r) => ({
            id: r.id,
            name: r.name,
            enabled: r.enabled,
            condition: r.prompt ?? "",
            action: "actions",
            label: "",
          })),
          ready.map(({ item }) => item),
          true,
          userId,
        );
        for (const { row, item } of ready) {
          const ids = new Set(results.get(item.id)!.ruleIds);
          for (const r of batch) row.answers.set(r.id, ids.has(r.id));
        }
      } catch (error) {
        for (const { row } of ready) row.errors.push(error);
      }
    }
  }
  const additions: Record<string, string[]> = {};
  const result = [];
  for (const { event, key, answers, errors } of rows) {
    for (const rule of individual) {
      if (answers.has(rule.id)) continue;
      try {
        const value = await runPromptSteps(
          userId,
          domain,
          event.item,
          rule,
          ["match"],
          logger,
          state.mode === "preview" ? { mode: "preview" } : {},
        );
        answers.set(rule.id, !!value);
      } catch (error) {
        errors.push(error);
      }
    }
    const { chosen, pending } = selectRuleActions(
      rules,
      (r) => answers.get(r.id),
      event.item,
      actionWindow(event, now),
    );
    const matches = [...chosen.keys()];
    if (key) {
      // Store answers, not only the winners. Another action may lose
      // eligibility before this same delivery is retried.
      if (!pending.length)
        additions[key] = rules
          .filter((r) => answers.get(r.id))
          .map((r) => r.id);
      else {
        // Keep just the decisions, never the linked source data. A retry
        // should pay for unresolved conditions only.
        for (const r of evaluated)
          if (answers.has(r.id))
            additions[hashId(key, r.id)] = answers.get(r.id) ? [r.id] : [];
      }
    }
    result.push({
      event,
      matches,
      chosen,
      failure: pending.length
        ? { error: errors[0], rules: pending }
        : undefined,
    });
  }
  if (Object.keys(additions).length) await rememberDecisions(userId, additions);
  return result;
}
