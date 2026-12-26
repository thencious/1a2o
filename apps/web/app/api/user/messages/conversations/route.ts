import { matchHistorySize } from "@/utils/automation/prompt-scope";
import { recentChatLines } from "@/utils/messages/conversation-lines";
import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { listConversations, listMessages } from "@/utils/beeper/service";
import { classifiedMessage } from "@/utils/automation/apply-classification";
import { labelRuleItems } from "@/utils/automation/local-rules-service";
export const GET = withAuth("messages/conversations", async (request) => {
  const cursor = request.nextUrl.searchParams.get("cursor") || undefined;
  if (cursor && cursor.length > 8192)
    return NextResponse.json({ error: "Invalid cursor" }, { status: 400 });
  const data = await listConversations(request.auth.userId, cursor);
  const originals = new Map<string, ReturnType<typeof classifiedMessage>>();
  const labels = await labelRuleItems(
    request.auth.userId,
    "messages",
    data.items.map((item) => ({
      id: item.id,
      title: item.title,
      text: item.preview,
      account: item.account,
      network: item.network,
      version: item.time,
    })),
    async (item) => {
      const thread = await listMessages(request.auth.userId, item.id);
      originals.set(item.id, classifiedMessage(item, thread.items));
      const messages = thread.items
        .filter(
          (message) =>
            !message.deleted &&
            Date.parse(message.time) <= Date.parse(item.version),
        )
        .sort(
          (a, b) =>
            Date.parse(a.time) - Date.parse(b.time) || a.id.localeCompare(b.id),
        );
      return recentChatLines(messages, matchHistorySize)
        .entries.map(
          (message) =>
            `${message.outgoing ? "You" : message.sender}: ${message.text.slice(0, 1000)}`,
        )
        .join("\n");
    },
    (item) => originals.get(item.id),
    request.logger,
  );
  return NextResponse.json(
    {
      ...data,
      items: data.items.map((item) => ({
        ...item,
        ruleLabels: labels[item.id] ?? [],
        ruleLabel: labels[item.id]?.[0] ?? null,
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
