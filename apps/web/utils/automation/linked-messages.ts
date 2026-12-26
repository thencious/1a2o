import "server-only";
import { assertBeeperOwner } from "@/utils/beeper/connection";
import { listConversations, listMessages } from "@/utils/beeper/service";
import type { ChatMessage, Conversation } from "@/utils/beeper/types";
import { SafeError } from "@/utils/error";
import { conversationGroups } from "@/utils/messages/conversation-group-store";
import { groupConversations } from "@/utils/messages/conversation-groups";
import { labelLookup } from "./label-store";
import { type ContextQuery, pageCursor, recentWindow } from "./context-query";

type Page = {
  newest: number;
  read: () => Promise<void>;
};

// Page independent feeds in time order. Reading a whole busy thread first
// would both miss newer replies elsewhere and waste requests on old pages.
export async function linkedMessages(userId: string, query: ContextQuery) {
  assertBeeperOwner(userId);
  const [groups, labelsFor] = await Promise.all([
    conversationGroups(userId),
    labelLookup(userId, "messages"),
  ]);
  const window = recentWindow<ReturnType<typeof messageRecord>>(query.limit);
  const chats = new Set<string>();
  const nextPage = pageCursor("Messages");
  const pending: Page[] = [];
  const deadline = Date.now() + 40_000;

  async function conversations(cursor?: string) {
    const page = await listConversations(userId, cursor);
    const actual = new Map(page.items.map((c) => [c.id, c]));
    for (const chat of groupConversations(page.items, groups)) {
      const labels = labelsFor(chat.id);
      // Group titles and labels belong to the conversation. Only the real
      // member carrying a message may match its account or network filter.
      for (const member of chat.members ?? [chat]) {
        const origin = actual.get(member.id);
        if (!origin || chats.has(origin.id)) continue;
        chats.add(origin.id);
        const known = {
          title: chat.title,
          network: origin.network,
          account: origin.account,
          labels,
        };
        if (!query.possible(known)) continue;
        scheduleHistory(origin, known);
      }
    }
    if (page.hasMore) {
      const next = nextPage(page.cursor);
      pending.push({
        newest: Math.min(...page.items.map((c) => timestamp(c.time))),
        read: () => conversations(next),
      });
    }
  }

  function scheduleHistory(
    origin: Conversation,
    known: Pick<Conversation, "title" | "account" | "network"> & {
      labels: string[];
    },
  ) {
    const advance = pageCursor("Message history");
    async function history(cursor?: string) {
      const page = await listMessages(userId, origin.id, cursor);
      for (const message of page.items) {
        if (
          message.deleted ||
          (!message.text?.trim() && !message.attachments?.length)
        )
          continue;
        const data = messageRecord(message, known);
        if (query.matches(data))
          window.add(
            JSON.stringify([origin.id, message.id]),
            Date.parse(message.time),
            data,
          );
      }
      if (page.hasMore) {
        const next = advance(page.cursor);
        const oldest = page.scanned?.[0]?.oldestTime;
        pending.push({
          newest: oldest
            ? timestamp(oldest)
            : Math.min(...page.items.map((m) => timestamp(m.time))),
          read: () => history(next),
        });
      }
    }
    pending.push({ newest: timestamp(origin.time), read: () => history() });
  }

  await conversations();
  while (pending.length) {
    pending.sort((a, b) => a.newest - b.newest);
    const cutoff = window.cutoff();
    if (cutoff !== undefined && pending[pending.length - 1].newest <= cutoff)
      break;
    if (Date.now() > deadline)
      throw new SafeError(
        "Messages context took too long. Narrow the conversation, app or account filter.",
      );
    const page = pending.pop();
    await page?.read();
  }
  return window.items();
}

function timestamp(time: string) {
  return Date.parse(time) || Number.POSITIVE_INFINITY;
}

function messageRecord(
  message: ChatMessage,
  known: Pick<Conversation, "title" | "account" | "network"> & {
    labels: string[];
  },
) {
  return {
    ...known,
    sender: message.sender,
    direction: message.outgoing ? "Outgoing" : "Incoming",
    time: message.time,
    text: message.text ?? "",
    attachments: message.attachments?.map((a) => a.name),
  };
}
