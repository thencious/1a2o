import type { Conversation } from "@/utils/beeper/types";

export type ContactPresence = "online" | "away" | "busy" | "offline";
export type RoomPresence = Record<string, ContactPresence>;
export function presenceRooms(conversation: Conversation) {
  return (conversation.members ?? [conversation]).filter(
    (room) =>
      !room.group &&
      room.id.endsWith(":messaging.localhost") &&
      /^(whatsapp|discord|slack|telegram)\//.test(room.accountId),
  );
}
