import "server-only";
import { ActionType } from "@/generated/prisma/enums";
import { runActionFunction } from "@/utils/ai/actions";
import { SafeError } from "@/utils/error";
import { executeAction, type Invocation } from "./execute";
import { mailEvent } from "./mail-event";
import { decodeWorkspaceAction, workspaceIntegration } from "./mail-action";

// Immediate and delayed mail rules share one entry point. Mail operations
// produced by a workflow go straight to the provider and cannot re-enter it.
type Dispatch = typeof runActionFunction;

// The mailbox calls its dispatcher once per action. Keep prior results local
// to this one execution. Delayed actions start a fresh run at their due time.
export function mailRuleDispatcher(count: number): Dispatch {
  const values: unknown[] = [];
  let cursor = 0;
  return async (options) => {
    const index = cursor++;
    const pipeline = { values, index, last: index === count - 1 };
    if (
      options.action.integrationName === workspaceIntegration &&
      options.action.type === ActionType.INTEGRATION
    )
      return dispatch(options, pipeline);
    const value = await runActionFunction(options);
    if (
      !value ||
      typeof value !== "object" ||
      !("success" in value) ||
      value.success !== false
    )
      values[index] = value ?? { success: true };
    return value;
  };
}
export const runMailRuleAction: Dispatch = (options) => dispatch(options);
async function dispatch(
  options: Parameters<Dispatch>[0],
  pipeline?: Invocation["pipeline"],
): ReturnType<Dispatch> {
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
      pipeline,
      key: row.id,
      name: "Mail automation",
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
}
