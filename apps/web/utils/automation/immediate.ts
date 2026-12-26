import "server-only";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";
import { eligibleEvents, planDelivery, type Observed } from "./events";
import { executeAction, runId, type Invocation } from "./execute";
import { runInOrder } from "./rule-execution";
import { recordMatchFailures, type WorkflowConfig } from "./workspace-store";

// An event that must return its result to the caller uses the same matching,
// ordering, authorization and checkpoints as a queued event. The caller owns
// its retry, so a partial failure is surfaced after the independent work.
export async function dispatchImmediate(
  userId: string,
  book: WorkflowConfig,
  source: Observed,
  logger: Logger,
  bind: (
    step: Invocation,
  ) => Pick<Invocation, "background" | "editor" | "options" | "conflict">,
  {
    pending,
    hasResult,
  }: { pending?: Set<string>; hasResult?: () => boolean } = {},
) {
  const now = Date.now();
  const event = {
    ...source,
    item: { ...source.item, time: source.item.time ?? now },
  };
  const plan = pending
    ? {
        actions: eligibleEvents(book, [event], now, {
          resume: (step) => pending.has(runId(step)),
        }),
        unresolved: new Map<Observed, never>(),
      }
    : await planDelivery(userId, book, [event], now);

  const errors: unknown[] = [];
  await runInOrder(
    plan.actions,
    async (step) => {
      const outcome = await executeAction(
        userId,
        { ...step, background: {}, ...bind(step) },
        logger,
        book,
      );
      if (outcome.status === "duplicate" && outcome.previousStatus === "failed")
        throw new SafeError(outcome.detail);
      return outcome.status;
    },
    (_, error) => errors.push(error),
  );
  const incomplete = plan.unresolved.get(event);
  if (incomplete) {
    await recordMatchFailures(userId, event.item, incomplete.rules);
    errors.push(incomplete.error);
  }
  if (errors.length) {
    // A separate failure must not discard an already committed editor
    // result. The journal owns the failure and the caller owns the result.
    if (!hasResult?.()) throw errors[0];
    logger.warn("Some rules failed alongside a completed result", {
      trigger: event.trigger,
      count: errors.length,
    });
  }
  return plan.actions.length;
}
