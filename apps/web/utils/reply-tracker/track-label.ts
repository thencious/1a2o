import type { ParsedMessage } from "@/utils/types";
import { internalDateToDate } from "@/utils/date";
import { getLabelsFromDb } from "./label-helpers";
import { replyLabelFor, type LabelIds } from "./label-mapping";
import { updateThreadTrackers } from "./handle-conversation-status";

// Reply reminders observe the result. They never decide which labels to keep.
export async function trackAppliedLabel({
  emailAccountId,
  message,
  label,
  labelId,
  replyLabels,
}: {
  emailAccountId: string;
  message: Pick<ParsedMessage, "threadId" | "id" | "internalDate">;
  label: string | undefined;
  labelId?: string | null;
  replyLabels?: LabelIds;
}) {
  const dbLabels = replyLabels ?? (await getLabelsFromDb(emailAccountId));
  const status = replyLabelFor(dbLabels, label, labelId);
  if (status)
    await updateThreadTrackers({
      emailAccountId,
      threadId: message.threadId,
      messageId: message.id,
      sentAt: internalDateToDate(message.internalDate),
      status,
    });
}
