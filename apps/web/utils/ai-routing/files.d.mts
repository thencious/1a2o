import type { ActionRoute } from "./catalog";
export function storedRoute(
  root: string,
  userId: string,
  action: string,
): Promise<ActionRoute | undefined>;
export function updateStoredRoutes(
  root: string,
  userId: string,
  updates: Record<string, ActionRoute | null>,
): Promise<void>;
