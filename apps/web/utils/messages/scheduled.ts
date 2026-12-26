import "server-only";
import { APIError } from "@beeper/desktop-api";
import { assertBeeperOwner } from "@/utils/beeper/connection";
import { sendMessage, writableBeeperChat } from "@/utils/beeper/service";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";
import prisma from "@/utils/prisma";
import { resolveMessageSendTime } from "./scheduled-time";

const scheduledMessageFields = {
  id: true,
  text: true,
  sendAt: true,
  timezone: true,
  status: true,
  failure: true,
  updatedAt: true,
} as const;

type MessageTiming = { localTime: string } | { delayMinutes: number };

function scheduledSendAt(when: MessageTiming, timezone: string) {
  if ("localTime" in when)
    return resolveMessageSendTime(when.localTime, timezone);
  if (
    !Number.isSafeInteger(when.delayMinutes) ||
    when.delayMinutes < 1 ||
    when.delayMinutes > 52_596_000
  )
    throw new SafeError("Choose a positive delay.");
  new Intl.DateTimeFormat("en", { timeZone: timezone });
  return new Date(Date.now() + when.delayMinutes * 60_000);
}

export function findScheduledMessage(
  userId: string,
  chatId: string,
  id: string,
) {
  return prisma.scheduledMessage.findFirst({
    where: { id, userId, chatId },
    select: scheduledMessageFields,
  });
}

export async function scheduleConversationMessage({
  userId,
  chatId,
  id,
  text,
  timezone,
  ...when
}: {
  userId: string;
  chatId: string;
  id: string;
  text: string;
  timezone: string;
} & MessageTiming) {
  assertBeeperOwner(userId);
  const existing = await findScheduledMessage(userId, chatId, id);
  if (existing) return existing;
  const sendAt = scheduledSendAt(when, timezone);
  await writableBeeperChat(userId, chatId);
  const saved = await prisma.scheduledMessage.upsert({
    where: { id },
    update: {},
    create: {
      id,
      userId,
      chatId,
      text,
      sendAt,
      nextAttemptAt: sendAt,
      timezone,
    },
  });
  if (saved.userId !== userId || saved.chatId !== chatId)
    throw new SafeError(
      "This scheduling request belongs to another conversation.",
    );
  return {
    id: saved.id,
    text: saved.text,
    sendAt: saved.sendAt,
    timezone: saved.timezone,
    status: saved.status,
    failure: saved.failure,
    updatedAt: saved.updatedAt,
  };
}

export async function updateScheduledMessage({
  userId,
  chatId,
  id,
  text,
  timezone,
  when,
  revision,
}: {
  userId: string;
  chatId: string;
  id: string;
  text: string;
  timezone: string;
  revision: string;
  when?: MessageTiming;
}) {
  assertBeeperOwner(userId);
  const sendAt = when ? scheduledSendAt(when, timezone) : undefined;
  await writableBeeperChat(userId, chatId);
  const [saved] = await prisma.scheduledMessage.updateManyAndReturn({
    where: {
      id,
      userId,
      chatId,
      status: "PENDING",
      updatedAt: new Date(revision),
    },
    data: {
      text,
      ...(sendAt ? { sendAt, nextAttemptAt: sendAt, timezone } : {}),
    },
    select: scheduledMessageFields,
  });
  if (!saved)
    throw new SafeError(
      "This message changed or has started sending. Reopen it to edit the current version.",
    );
  return saved;
}

export function listScheduledMessages(userId: string, chatId: string) {
  assertBeeperOwner(userId);
  return prisma.scheduledMessage.findMany({
    where: { userId, chatId, status: { in: ["PENDING", "SENDING", "FAILED"] } },
    orderBy: [{ sendAt: "asc" }, { id: "asc" }],
    select: scheduledMessageFields,
  });
}

export async function cancelScheduledMessage(
  userId: string,
  id: string,
  expected?: { chatId: string; revision: string },
) {
  assertBeeperOwner(userId);
  const result = await prisma.scheduledMessage.updateMany({
    where: {
      id,
      userId,
      status: { in: ["PENDING", "FAILED"] },
      ...(expected && {
        chatId: expected.chatId,
        updatedAt: new Date(expected.revision),
      }),
    },
    data: { status: "CANCELED" },
  });
  if (!result.count)
    throw new SafeError("This message is no longer waiting to send.");
  return { canceled: true };
}

export async function sendScheduledMessageNow(
  userId: string,
  id: string,
  revision: string,
  logger: Logger,
) {
  assertBeeperOwner(userId);
  const message = await prisma.scheduledMessage.findFirst({
    where: { id, userId, updatedAt: new Date(revision), status: "PENDING" },
  });
  if (!message)
    throw new SafeError(
      "This message changed or is no longer waiting to send.",
    );
  const result = await submitScheduledMessage(
    userId,
    message,
    logger,
    new Date(),
  );
  if (result === "skipped")
    throw new SafeError("This message changed or has started sending.");
  return { result };
}

export async function processDueScheduledMessages(
  userId: string,
  logger: Logger,
) {
  assertBeeperOwner(userId);
  const now = new Date();
  const due = await prisma.scheduledMessage.findMany({
    where: {
      userId,
      status: { in: ["PENDING", "SENDING"] },
      sendAt: { lte: now },
      nextAttemptAt: { lte: now },
    },
    orderBy: { nextAttemptAt: "asc" },
    take: 5,
  });
  const results = await Promise.all(
    due.map((message) => submitScheduledMessage(userId, message, logger)),
  );
  return {
    submitted: results.filter((result) => result === "submitted").length,
  };
}

async function submitScheduledMessage(
  userId: string,
  message: NonNullable<
    Awaited<ReturnType<typeof prisma.scheduledMessage.findFirst>>
  >,
  logger: Logger,
  sendNowAt?: Date,
) {
  const lease = new Date(Date.now() + 5 * 60_000);
  const claim = await prisma.scheduledMessage.updateMany({
    where: {
      id: message.id,
      status: message.status,
      nextAttemptAt: message.nextAttemptAt,
      updatedAt: message.updatedAt,
    },
    data: {
      status: "SENDING",
      nextAttemptAt: lease,
      ...(sendNowAt ? { sendAt: sendNowAt } : {}),
    },
  });
  if (!claim.count) return "skipped";
  const where = {
    id: message.id,
    status: "SENDING" as const,
    nextAttemptAt: lease,
  };
  try {
    await sendMessage(userId, {
      chatId: message.chatId,
      requestId: message.id,
      text: message.text,
    });
  } catch (error) {
    // The existing Beeper receipt prevents duplicate sends across retries and restarts.
    const retry =
      error instanceof APIError &&
      (error.status === undefined ||
        error.status === 401 ||
        error.status === 429 ||
        error.status >= 500);
    await prisma.scheduledMessage.updateMany({
      where,
      data: retry
        ? {
            status: "PENDING",
            nextAttemptAt: new Date(Date.now() + 60_000),
          }
        : {
            status: "FAILED",
            failure:
              error instanceof SafeError
                ? error.message
                : "Delivery could not be confirmed. Check the conversation before sending again.",
          },
    });
    logger.warn("Scheduled message was not submitted", {
      scheduledMessageId: message.id,
      retry,
    });
    return retry ? "retry" : "failed";
  }
  await prisma.scheduledMessage.updateMany({
    where,
    data: { status: "SUBMITTED", failure: null },
  });
  return "submitted";
}
