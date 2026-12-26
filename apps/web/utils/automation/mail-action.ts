import { upgradeAction } from "./upgrade";
import { getIntegrationActionLabel } from "@/utils/mcp/tool-specs";
import {
  actionNames,
  actionProblem,
  ruleAction,
  type RuleAction,
} from "./workspace";

export const workspaceIntegration = "1a2o-workspace";
type Stored = {
  integrationName?: string | null;
  integrationToolName?: string | null;
  integrationArgs?: unknown;
};
export function encodeWorkspaceAction(action: RuleAction) {
  return {
    integrationName: workspaceIntegration,
    integrationToolName: action.kind,
    integrationArgs: { config: JSON.stringify(action) },
  };
}
export function decodeWorkspaceAction(row: Stored) {
  if (
    row.integrationName !== workspaceIntegration ||
    !row.integrationArgs ||
    typeof row.integrationArgs !== "object" ||
    !("config" in row.integrationArgs) ||
    typeof row.integrationArgs.config !== "string"
  )
    return null;
  try {
    const stored = JSON.parse(row.integrationArgs.config);
    if (stored?.kind !== row.integrationToolName) return null;
    return ruleAction.safeParse(upgradeAction(stored)).data ?? null;
  } catch {
    return null;
  }
}
export function mailActionProblem(row: Stored) {
  const action = decodeWorkspaceAction(row);
  return action
    ? actionProblem(action, "mail")
    : "Choose a valid workspace action.";
}
export function ruleIntegrationLabel(row?: Stored | null) {
  if (
    row?.integrationName === workspaceIntegration &&
    row.integrationToolName &&
    Object.hasOwn(actionNames, row.integrationToolName)
  )
    return actionNames[row.integrationToolName as RuleAction["kind"]];
  const migrated = row && decodeWorkspaceAction(row);
  return migrated
    ? actionNames[migrated.kind]
    : getIntegrationActionLabel(row ?? undefined);
}
