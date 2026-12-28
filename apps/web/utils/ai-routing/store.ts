import "server-only";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { actions, type ActionRoute } from "./catalog";
import { storedRoute, updateStoredRoutes } from "./files.mjs";
export async function readActionRoute(
  userId: string | undefined,
  action: string,
): Promise<ActionRoute | undefined> {
  if (!userId || !actions.has(action)) return;
  return storedRoute(localWorkspaceRoot(), userId, action);
}
export async function saveActionRoutes(
  userId: string,
  updates: Record<string, ActionRoute | null>,
) {
  if (Object.keys(updates).some((action) => !actions.has(action)))
    throw new Error("Unknown AI action");
  await updateStoredRoutes(localWorkspaceRoot(), userId, updates);
}
