import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { runInSequence } from "@/utils/storage/files.mjs";
import type { ConversationGroup } from "./conversation-groups";

export async function conversationGroups(
  userId: string,
): Promise<ConversationGroup[]> {
  const file = userDataFile("conversation-groups", userId);
  return (
    (await readEncryptedJson<ConversationGroup[]>(file, {
      allowLegacy: true,
    })) ?? []
  );
}

export async function saveConversationGroup(
  userId: string,
  group: ConversationGroup,
) {
  const file = userDataFile("conversation-groups", userId);
  return runInSequence(file, async () => {
    const groups = await conversationGroups(userId);
    const ids = new Set(group.members.map((member) => member.id));
    const overlapping = groups.filter((item) =>
      item.members.some((member) => ids.has(member.id)),
    );
    const members = [
      ...new Map(
        [...overlapping.flatMap((item) => item.members), ...group.members].map(
          (member) => [member.id, member],
        ),
      ).values(),
    ];
    if (members.length > 20)
      throw new Error(
        "A combined conversation can contain up to 20 conversations.",
      );
    const next = [
      ...groups.filter((item) => !overlapping.includes(item)),
      { ...group, members },
    ];
    await writeEncryptedJson(file, next);
    return group;
  });
}
