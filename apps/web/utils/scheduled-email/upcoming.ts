import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { ScheduledEmailStatus } from "@/generated/prisma/enums";
import prisma from "@/utils/prisma";

const UPCOMING_STATUSES: ScheduledEmailStatus[] = [
  "PENDING",
  "PROCESSING",
  "BLOCKED_AUTH",
  "FAILED",
  "UNCERTAIN",
];

type UpcomingScheduledEmail = {
  id: string;
  status: ScheduledEmailStatus;
  sendAt: Date;
  threadId: string | null;
  error: string | null;
  to: string | null;
  subject: string | null;
  draftMessageIds: string[];
};

/**
 * Reads recipient and subject out of the payload JSON instead of selecting it:
 * a scheduled send carries its body, and older ones their attachments, which
 * run to megabytes.
 */
export async function getUpcomingData(emailAccountId: string) {
  const scheduledEmails = await prisma.$queryRaw<UpcomingScheduledEmail[]>`
    SELECT
      "id",
      "status",
      "sendAt",
      "threadId",
      "error",
      "payload" -> 'email' ->> 'to' AS "to",
      "payload" -> 'email' ->> 'subject' AS "subject",
      "draftMessageIds"
    FROM "ScheduledEmail"
    WHERE "emailAccountId" = ${emailAccountId}
      AND NOT "heldForUndo"
      AND "status"::text IN (${Prisma.join(UPCOMING_STATUSES)})
    ORDER BY "sendAt" ASC
    LIMIT 200
  `;
  return { scheduledEmails };
}
