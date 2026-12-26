import prisma from "@/utils/prisma";
import { isDuplicateError } from "@/utils/prisma-helpers";
import { GroupItemSource, GroupItemType } from "@/generated/prisma/enums";

export async function addGroupItem(data: {
  groupId: string;
  type: GroupItemType;
  value: string;
  exclude?: boolean;
}) {
  return saveGroupItem({
    ...data,
    source: GroupItemSource.USER,
  });
}

export async function saveGroupItem({
  groupId,
  type,
  value,
  exclude,
  reason,
  threadId,
  messageId,
  source,
}: {
  groupId: string;
  type: GroupItemType;
  value: string;
  exclude?: boolean;
  reason?: string | null;
  threadId?: string | null;
  messageId?: string | null;
  source: GroupItemSource;
}) {
  const normalizedValue = normalizeGroupItemValue(value);
  if (!normalizedValue) throw new Error("Learned pattern cannot be empty");

  const updateData = {
    exclude,
    reason,
    threadId,
    messageId,
    // Inferred inclusions retain their original provenance for spam cleanup.
    source:
      source === GroupItemSource.USER || exclude === true ? source : undefined,
  };
  // Older installations stored the original From header casing. The unique
  // index is case sensitive, so an ordinary normalized upsert could create a
  // second row and invalidate a user's earlier exclusion.
  const variant =
    type === GroupItemType.FROM &&
    (await prisma.groupItem.findFirst({
      where: legacySenderWhere(groupId, normalizedValue),
      select: { id: true },
    }));
  const updateWhere = {
    groupId,
    type,
    value: variant ? senderValue(normalizedValue) : normalizedValue,
    ...(source !== GroupItemSource.USER && {
      source: { not: GroupItemSource.USER },
    }),
  };

  const updated = await prisma.groupItem.updateMany({
    where: updateWhere,
    data: updateData,
  });
  // An existing manual correction may have rejected this automatic update.
  // Never create a competing row under a different spelling.
  if (updated.count > 0 || variant) return;

  try {
    return await prisma.groupItem.create({
      data: {
        groupId,
        type,
        value: normalizedValue,
        ...updateData,
        exclude: exclude ?? false,
        source,
      },
    });
  } catch (error) {
    if (!isDuplicateError(error)) throw error;
  }

  await prisma.groupItem.updateMany({
    where: updateWhere,
    data: updateData,
  });
}

export async function deleteGroupItem({
  id,
  emailAccountId,
}: {
  id: string;
  emailAccountId: string;
}) {
  await prisma.groupItem.delete({
    where: { id, group: { emailAccountId } },
  });
}

export function normalizeGroupItemValue(value: string) {
  return value.trim().toLowerCase();
}

// IN with a case-insensitive comparison treats literal "_" and "%" as
// address characters, not single- and multi-character ILIKE wildcards.
export function senderValue(value: string) {
  return { in: [normalizeGroupItemValue(value)], mode: "insensitive" as const };
}

export function legacySenderWhere(groupId: string, value: string) {
  return {
    groupId,
    type: GroupItemType.FROM,
    value: senderValue(value),
    NOT: { value: normalizeGroupItemValue(value) },
  };
}
