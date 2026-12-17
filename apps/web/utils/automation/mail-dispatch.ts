import "server-only";
import { ActionType } from "@/generated/prisma/enums";
import { runActionFunction } from "@/utils/ai/actions";
import { SafeError } from "@/utils/error";
import { executeAction } from "./execute";
import { mailEvent } from "./observe";
import { decodeWorkspaceAction, workspaceIntegration } from "./mail-action";

// Immediate and delayed mail rules share one entry point. Mail operations
// produced by a workflow go straight to the provider and cannot re-enter it.
export const runMailRuleAction: typeof runActionFunction = async (options) => {
  const { action: row, emailAccount, email, logger } = options;
  if (
    row.type !== ActionType.INTEGRATION ||
    row.integrationName !== workspaceIntegration
  )
    return runActionFunction(options);
  const action = decodeWorkspaceAction(row);
  if (!action) throw new SafeError("Invalid workspace action.");
  const result = await executeAction(
    emailAccount.userId,
    {
      source: "mail",
      key: row.id,
      name: "Mail rule",
      item: {
        ...mailEvent(email, emailAccount.email),
        mailboxId: emailAccount.id,
      },
      action,
    },
    logger,
  );
  return result.status === "skipped"
    ? { skipped: true, reason: result.detail }
    : { success: true };
};
