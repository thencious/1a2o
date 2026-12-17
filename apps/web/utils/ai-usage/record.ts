import "server-only";
import { createScopedLogger } from "@/utils/logger";
import { ownerLedger, isUsageOwner } from "./store";
import { meteredResponse, type Counters } from "./meter.mjs";
import type { EventInput } from "./ledger.mjs";

const logger = createScopedLogger("ai-usage");
type RequestDetails = Pick<EventInput, "type" | "model" | "feature" | "items">;
type Finish = (status: number | null, details?: Counters) => void;
function begin(userId: string, input: RequestDetails): Finish | undefined {
  if (!isUsageOwner(userId)) return;
  const started = Date.now();
  try {
    const ledger = ownerLedger(userId);
    const id = ledger.start(input, started);
    return (status, counters = {}) => {
      const failed = counters.failed || status === null || status >= 400;
      const outcome = failed
        ? "failed"
        : counters.incomplete
          ? "incomplete"
          : "succeeded";
      try {
        ledger.finish(id, outcome, status, Date.now() - started, counters);
      } catch {
        logger.warn("Could not finish usage entry", { type: input.type });
      }
    };
  } catch {
    logger.warn("Could not record usage", { type: input.type });
  }
}

export function usageFetch(
  userId: string,
  details: RequestDetails,
): typeof fetch {
  return async (url, init) => {
    const finish = begin(userId, details);
    try {
      const response = await fetch(url, init);
      if (!finish) return response;
      return meteredResponse(response, (counts) =>
        finish(response.status, counts),
      );
    } catch (error) {
      finish?.(null);
      throw error;
    }
  };
}

export async function trackOperation<T>(
  userId: string,
  details: RequestDetails,
  run: (counters: Counters) => Promise<T>,
): Promise<T> {
  const finish = begin(userId, details);
  const counters: Counters = {};
  try {
    const result = await run(counters);
    finish?.(200, counters);
    return result;
  } catch (error) {
    const status =
      error instanceof Error &&
      "status" in error &&
      typeof error.status === "number" &&
      error.status >= 400
        ? error.status
        : null;
    finish?.(status, counters);
    throw error;
  }
}

export function submittedItems(headers?: HeadersInit) {
  const n = Number(new Headers(headers).get("x-inbox-zero-items"));
  return Number.isSafeInteger(n) && n > 0 && n <= 1000 ? n : null;
}
