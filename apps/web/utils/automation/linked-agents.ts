import "server-only";
import { localAgentsRequest } from "@/utils/agents/service";
import type { AgentsMetadata } from "@/utils/agents/types";
import { readAgentProbe } from "@/utils/agents/probe";
import { SafeError } from "@/utils/error";
import { type ContextQuery, pageCursor, recentWindow } from "./context-query";

type Turn = {
  id: string;
  at?: number;
  messages: { role: "assistant" | "user"; text: string }[];
};
type Page = { turns: Turn[]; cursor?: string | null };
type Chat = AgentsMetadata["chats"][number];
type Feed = {
  chat: Chat;
  newest: number;
  cursor?: string;
  advance: ReturnType<typeof pageCursor>;
};

export async function linkedAgents(userId: string, query: ContextQuery) {
  // This is the same owner-checked catalog used in the Agents picker. Never
  // take a thread ID, a file path, or a terminal command from a rule.
  const { chats }: AgentsMetadata = await localAgentsRequest(
    userId,
    "/metadata",
  );
  const pending: Feed[] = chats
    .filter((c) => query.possible({ title: c.title }))
    .map((chat) => ({
      chat,
      newest: millis(chat.lastEndedAt) || Number.POSITIVE_INFINITY,
      advance: pageCursor("Agents"),
    }));
  const window = recentWindow<unknown>(query.limit);
  const deadline = Date.now() + 40_000;
  while (pending.length) {
    pending.sort((a, b) => b.newest - a.newest);
    const cutoff = window.cutoff();
    if (cutoff !== undefined && pending[0].newest <= cutoff) break;
    if (Date.now() > deadline)
      throw new SafeError(
        "Agents context took too long. Narrow the title filter.",
      );
    const batch = pending
      .splice(0, 4)
      .filter((p) => cutoff === undefined || p.newest > cutoff);
    const pages = await readAgentProbe<Page[]>(
      "context_probe.py",
      batch.map(({ chat, cursor }) => ({ id: chat.id, cursor })),
    ).catch(() => {
      throw new SafeError(
        "Could not read agent conversations. Check the local Agents connection.",
      );
    });
    for (const [i, { chat, advance }] of batch.entries()) {
      const { turns, cursor } = pages[i];
      for (const turn of turns) {
        const text = turn.messages.map((m) => m.text).join("\n");
        if (!text || !query.matches({ title: chat.title, text })) continue;
        const at = millis(turn.at ?? chat.lastEndedAt);
        window.add(JSON.stringify([chat.id, turn.id]), at, {
          title: chat.title,
          model: chat.model,
          time: at,
          messages: turn.messages,
        });
      }
      if (cursor)
        pending.push({
          chat,
          advance,
          cursor: advance(cursor),
          newest: millis(turns.at(-1)?.at) || Number.POSITIVE_INFINITY,
        });
    }
  }
  return window.items();
}

function millis(at?: number) {
  if (!at) return 0;
  return at < 1e12 ? at * 1000 : at;
}
