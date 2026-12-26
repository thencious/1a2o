import { ActionType, SystemType } from "@/generated/prisma/enums";
import { internalDateToDate } from "@/utils/date";
import type { RuleWithActions } from "@/utils/types";

// Limit automatic delivery at the source. Bulk tagging has its own label-only
// snapshot. Never apply a newly enabled archive to mail waiting for catch-up.
export function incomingMailRules(
  rules: RuleWithActions[],
  internalDate: string | null | undefined,
  source: "desktop" | "webhook",
) {
  const receivedAt = internalDateToDate(internalDate, {
    fallbackToNow: false,
  }).getTime();
  return rules.flatMap((rule) => {
    const actions = rule.actions.filter((action) => {
      if (
        action.type === ActionType.ARCHIVE &&
        rule.systemType === SystemType.COLD_EMAIL
      ) {
        return (
          receivedAt >=
          Math.max(rule.updatedAt.getTime(), action.createdAt.getTime())
        );
      }
      return (
        source === "webhook" ||
        action.type === ActionType.LABEL ||
        action.type === ActionType.DRAFT_EMAIL
      );
    });
    return actions.length ? [{ ...rule, actions }] : [];
  });
}
