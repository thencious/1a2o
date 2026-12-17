"use client";
import { agentCommandAction } from "@/utils/actions/agents";
import { getActionErrorMessage } from "@/utils/error";
import type { z } from "zod";
import type { agentEditorCommand } from "@/utils/actions/agents.validation";
export async function command<T = unknown>(
  input: z.infer<typeof agentEditorCommand>,
): Promise<T> {
  const result = await agentCommandAction(input);
  if (!result || result.serverError || result.validationErrors)
    throw new Error(getActionErrorMessage(result ?? {}));
  return result.data as T;
}

export function agentSocketUrl(url: string) {
  const endpoint = new URL(url);
  endpoint.host = window.location.host;
  endpoint.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  endpoint.pathname = "/api/local-agents-terminal";
  return endpoint;
}

export type AgentConnection = {
  status:
    | "Connecting"
    | "Connected"
    | "Reconnecting"
    | "Disconnected"
    | "CLI exited";
  detail?: string;
};
