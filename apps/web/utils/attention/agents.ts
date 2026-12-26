import { localWorkspaceRoot } from "@/utils/local-workspace";
import "server-only";
import { readAgentProbe } from "@/utils/agents/probe";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { AgentAttentionSnapshot } from "./types";

export async function readAgentAttention(): Promise<AgentAttentionSnapshot[]> {
  const root = localWorkspaceRoot();
  let panels: { chat_id?: string; chat_title?: string }[];
  try {
    panels = JSON.parse(
      await readFile(resolve(root, ".context/agents/panels.json"), "utf8"),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const threadIds = [
    ...new Set(panels.map((panel) => panel.chat_id).filter(Boolean)),
  ];
  if (!threadIds.length) return [];
  const agents = await readAgentProbe<AgentAttentionSnapshot[]>(
    "attention_probe.py",
    { threadIds },
  );
  return agents.map((agent) => ({
    ...agent,
    title:
      panels.find((panel) => panel.chat_id === agent.id)?.chat_title || "Agent",
  }));
}
