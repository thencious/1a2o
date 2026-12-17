import "server-only";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createScopedLogger } from "@/utils/logger";
import { SafeError } from "@/utils/error";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { ownerLedger, isUsageOwner } from "./store";
import { routerDatabase } from "./ledger.mjs";
import { updatePanels } from "./panels";
import { combineSources, readSource } from "./report";
import type { DashboardData, PlanUsage } from "./metrics";

export async function getAiUsage(
  userId: string,
  day: string,
): Promise<DashboardData> {
  if (!isUsageOwner(userId))
    throw new SafeError(
      "Usage is available only to this installation's owner.",
      403,
    );
  const root = localWorkspaceRoot();
  const warnings: string[] = [];
  const sources: ReturnType<typeof readSource>[] = [];
  let plan: PlanUsage | null = null;
  const apiKey = process.env.OPENROUTER_API_KEY;
  const allowance = apiKey ? readAllowance() : null;
  try {
    const ledger = ownerLedger(userId);
    if (
      userId === process.env.LOCAL_AGENTS_OWNER_ID &&
      process.env.LOCAL_AGENTS_ENABLED === "true"
    ) {
      try {
        plan = await updatePanels(root, ledger);
      } catch {
        warnings.push(
          "Agent activity could not be refreshed. Showing saved activity.",
        );
      }
    }
    sources.push(readSource(ledger.db, day));
  } catch {
    warnings.push("ChatGPT, Agents and voice history is unavailable.");
  }
  if (apiKey) {
    const path = routerDatabase(root, apiKey);
    try {
      if (existsSync(path)) {
        const db = new DatabaseSync(path, { readOnly: true });
        try {
          sources.push(readSource(db, day, true));
        } finally {
          db.close();
        }
      } else warnings.push("No OpenRouter history was found for this key.");
    } catch {
      warnings.push("OpenRouter history is unavailable.");
    }
  }
  const limits = await allowance;
  if (apiKey && !limits)
    warnings.push(
      "The OpenRouter gateway is offline. Live limits are unavailable.",
    );
  if (!sources.length)
    throw new SafeError(
      "Usage history is unavailable. Refresh to try again.",
      503,
    );
  return {
    day,
    generatedAt: Date.now(),
    limits,
    plan,
    warnings,
    ...combineSources(sources),
  };
}

async function readAllowance(): Promise<DashboardData["limits"]> {
  try {
    const res = await fetch("http://127.0.0.1:3010/health", {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const {
      dailyUsed,
      perDay,
      perMinute,
      backfillUsed,
      backfillLimit,
      nextResetAt,
    } = await res.json();
    if (
      ![dailyUsed, perDay, perMinute, backfillUsed, backfillLimit].every(
        Number.isSafeInteger,
      ) ||
      typeof nextResetAt !== "string"
    )
      return null;
    return {
      dailyUsed,
      perDay,
      perMinute,
      backfillUsed,
      backfillLimit,
      nextResetAt,
    };
  } catch {
    return null;
  }
}

let nextPanelUpdate = 0;
const logger = createScopedLogger("usage");
export async function capturePanelUsage(userId: string) {
  if (
    Date.now() < nextPanelUpdate ||
    !isUsageOwner(userId) ||
    userId !== process.env.LOCAL_AGENTS_OWNER_ID ||
    process.env.LOCAL_AGENTS_ENABLED !== "true"
  )
    return;
  nextPanelUpdate = Date.now() + 15_000;
  try {
    await updatePanels(localWorkspaceRoot(), ownerLedger(userId));
  } catch {
    logger.warn("Agent usage refresh failed");
  }
}
