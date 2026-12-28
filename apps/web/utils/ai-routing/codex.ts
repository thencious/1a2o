import "server-only";
import { readAgentProbe } from "@/utils/agents/probe";

export function canUseLocalAgents(userId: string) {
  return (
    !!userId &&
    process.env.LOCAL_AGENTS_ENABLED === "true" &&
    process.env.LOCAL_AGENTS_OWNER_ID === userId
  );
}

// Check the daemon's actual sign-in. Enabling the Agents tab by itself does
// not grant access to a subscription or permission to spend an API key.
export async function connectedCodex(userId: string) {
  if (!canUseLocalAgents(userId)) return null;
  return readAgentProbe<{ model: string | null } | null>(
    "action_bridge.py",
    { op: "status" },
    4000,
  ).catch(() => null);
}
