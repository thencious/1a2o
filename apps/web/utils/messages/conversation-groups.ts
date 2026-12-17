import type { Conversation } from "@/utils/beeper/types";
import { messagingDisplayName } from "@/utils/contacts/conversation-names";
import { combinedContactName } from "@/utils/contacts/combine";
export type ConversationGroup = {
  id: string;
  title: string;
  members: Conversation[];
};
export function groupConversations(
  items: Conversation[],
  groups: ConversationGroup[],
): Conversation[] {
  if (!groups.length) return items;
  const byId = new Map(items.map((item) => [item.id, item]));
  const grouped = new Set(
    groups.flatMap((group) => group.members.map((member) => member.id)),
  );
  return [
    ...items.filter((item) => !grouped.has(item.id)),
    ...groups
      .filter((group) => group.members.some((member) => byId.has(member.id)))
      .map((group) => {
        const members = group.members.map(
          (member) => byId.get(member.id) ?? member,
        );
        const latest = [...members].sort(
          (a, b) => Date.parse(b.time) - Date.parse(a.time),
        )[0];
        const savedTitle = members.find(
          (member) => member.network.trim().toLowerCase() === "whatsapp",
        )
          ? messagingDisplayName(group.title, "WhatsApp")
          : group.title;
        return {
          ...latest,
          id: group.id,
          title: combinedContactName([
            ...members.map((member) =>
              messagingDisplayName(member.title, member.network),
            ),
            savedTitle,
          ]),
          unread: members.reduce((sum, item) => sum + item.unread, 0),
          members,
          group: members.some((item) => item.group),
        };
      }),
  ].sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
}

export function conversationHistoryScope(conversation: Conversation) {
  return JSON.stringify([
    conversation.id,
    conversation.members?.map((member) => member.id).sort(),
  ]);
}
