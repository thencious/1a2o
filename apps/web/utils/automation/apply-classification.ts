import "server-only";
import type { Logger } from "@/utils/logger";
import type { LocalRule, RuleItem, RuleDomain } from "./local-rules";
import { executeAction } from "./execute";
import type { RuleEvent } from "./workspace";
import { hashId } from "./workspace-store";

export async function applyClassification(
  userId: string,
  source: RuleDomain,
  rule: LocalRule,
  item: RuleItem,
  since: number,
  metadata: Partial<RuleEvent> & { time: number },
  logger: Logger,
) {
  // Historical pages can be classified again without replaying their side effects.
  if (
    !rule.enabled ||
    !Number.isFinite(metadata.time) ||
    metadata.time < since ||
    metadata.time > Date.now() + 60_000
  )
    return;
  for (const [index, action] of (rule.steps ?? []).entries()) {
    try {
      await executeAction(
        userId,
        {
          source,
          key: hashId("classifier", rule.id, index),
          name: rule.name,
          item: {
            ...item,
            itemId: item.id,
            ...metadata,
            id: hashId(item.id, item.version || metadata.time),
          },
          action,
        },
        logger,
      );
    } catch {
      logger.warn("Could not run classification action", {
        source,
        action: action.kind,
      });
    }
  }
}
