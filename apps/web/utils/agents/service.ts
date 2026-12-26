import { localWorkspaceRoot } from "@/utils/local-workspace";
import "server-only";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { env } from "@/env";
import { readThreadNames } from "./conversation-index";
import { readSavedConversations } from "./saved-conversations";
import type { AgentsState, AgentsMetadata } from "./types";
import { SafeError } from "@/utils/error";

export async function localAgentsRequest(
  userId: string,
  path: "/state" | "/metadata" | "/command",
  input?: unknown,
) {
  if (
    env.LOCAL_AGENTS_ENABLED !== "true" ||
    env.LOCAL_AGENTS_OWNER_ID !== userId
  )
    throw new SafeError(
      "Agents is available only to the configured owner of this local installation.",
    );
  let response: Response;
  const health = () =>
    fetch("http://127.0.0.1:3011/health", {
      headers: { Authorization: `Bearer ${env.INTERNAL_API_KEY}` },
      signal: AbortSignal.timeout(1000),
      cache: "no-store",
    })
      .then((response) => response.ok)
      .catch(() => false);
  if (!(await health())) {
    const root = localWorkspaceRoot();
    const child = spawn(
      process.execPath,
      [resolve(root, "scripts/local-agents/server.mjs")],
      { cwd: root, detached: true, windowsHide: true, stdio: "ignore" },
    );
    child.on("error", () => {});
    child.unref();
    for (let attempt = 0; attempt < 30; attempt++) {
      if (await health()) break;
      await delay(200);
    }
  }
  try {
    response = await fetch(`http://127.0.0.1:3011${path}`, {
      method: input === undefined ? "GET" : "POST",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${env.INTERNAL_API_KEY}`,
        "Content-Type": "application/json",
      },
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      signal: AbortSignal.timeout(50_000),
    });
  } catch {
    throw new SafeError(
      "The local Agents service is unavailable. Open 1a2o again to start it.",
    );
  }
  const result = await response.json();
  if (!response.ok)
    throw new SafeError(result.error || "The local agent request failed.");
  if (path === "/state") {
    const state: AgentsState = result;
    const ids = new Set(state.panels.map((panel) => panel.chat_id));
    for (const task of state.tasks)
      if (
        task.chat_id &&
        !["cancelled", "sent", "failed"].includes(task.status)
      )
        ids.add(task.chat_id);
    const names = await readThreadNames(ids);
    return { ...state, names };
  }
  if (path === "/metadata") {
    const catalog: AgentsMetadata = result;
    const ids = catalog.chats.map((chat) => chat.id);
    const [names, conversations] = await Promise.all([
      readThreadNames(ids),
      readSavedConversations(ids),
    ]);
    for (const chat of catalog.chats) {
      if (names[chat.id]) chat.title = names[chat.id];
      const saved = conversations.get(chat.id);
      if (saved) Object.assign(chat, saved);
    }
  }
  return result;
}
