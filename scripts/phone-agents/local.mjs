import { createRequire } from "node:module";
import { readThreadNames } from "../../apps/web/utils/agents/conversation-index.ts";
import { publicPanels } from "./chat.mjs";

const require = createRequire(
  new URL("../../apps/web/package.json", import.meta.url),
);
export const { WebSocket } = require("ws");

export function desktopAgents(env = process.env) {
  if (
    env.LOCAL_AGENTS_ENABLED !== "true" ||
    !env.LOCAL_AGENTS_OWNER_ID ||
    !env.INTERNAL_API_KEY
  )
    throw new Error("Local Agents is not configured.");
  const origin = new URL(env.NEXT_PUBLIC_BASE_URL).origin;
  async function request(path, input) {
    const response = await fetch(`http://127.0.0.1:3011${path}`, {
      redirect: "error",
      method: input ? "POST" : "GET",
      body: input && JSON.stringify(input),
      headers: {
        authorization: `Bearer ${env.INTERNAL_API_KEY}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("Could not reach Agents.");
    return response.json();
  }
  return {
    async list() {
      const { panels } = await request("/state");
      return publicPanels(
        panels,
        await readThreadNames(panels.map((p) => p.chat_id)),
      );
    },
    async open({ id, thread }) {
      const { url } = await request("/command", {
        op: "connect",
        view: "app",
        id,
        threadId: thread,
      });
      const ticket = new URL(url);
      if (
        ticket.origin !== "ws://127.0.0.1:3011" ||
        ticket.pathname !== "/terminal"
      )
        throw new Error("Invalid local connection.");
      return new WebSocket(ticket, {
        origin,
        handshakeTimeout: 10_000,
        perMessageDeflate: false,
      });
    },
  };
}
