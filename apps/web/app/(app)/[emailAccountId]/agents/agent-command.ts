"use client";
import { agentCommandAction } from "@/utils/actions/agents";
import { agentEndpoint } from "@/utils/agents/agent-socket";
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
  return agentEndpoint(url, window.location.origin);
}

// A CLI-only panel has no chat socket. Use a single-use ticket for the same
// rename RPC as /rename without writing to the terminal or opening its editor.
export async function renameFromTerminal(
  id: string,
  threadId: string,
  name: string,
) {
  const { url } = await command<{ url: string }>({
    op: "connect",
    id,
    view: "app",
    threadId,
  });
  const socket = new WebSocket(agentSocketUrl(url));
  const token = crypto.randomUUID();
  const timeout = AbortSignal.timeout(20_000);
  try {
    await new Promise<void>((resolve, reject) => {
      const failed = () =>
        reject(new Error("Codex did not confirm the new conversation name."));
      timeout.onabort = socket.onerror = socket.onclose = failed;
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === "error") return failed();
        if (message.type === "ready") {
          if (message.threadId !== threadId) return failed();
          socket.send(JSON.stringify({ type: "rename", token, name }));
        } else if (message.type === "result" && message.token === token) {
          if (message.error) reject(new Error(message.error));
          else resolve();
        }
      };
    });
  } finally {
    timeout.onabort = null;
    socket.close();
  }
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
