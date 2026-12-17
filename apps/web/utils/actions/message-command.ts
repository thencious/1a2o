"use server";
import { runConfiguredCommand } from "@/utils/automation/run-command";

import { z } from "zod";
import { actionClient, actionClientUser } from "./safe-action";
import { aiProcessAssistantChat } from "@/utils/ai/assistant/chat";
import { assertBeeperOwner } from "@/utils/beeper/connection";
import { readRuns, takeDraft } from "@/utils/automation/workspace-store";
import { SafeError } from "@/utils/error";
import { commandOriginText } from "@/utils/messages/slash-context";
import {
  cancelScheduledMessage,
  findScheduledMessage,
  scheduleConversationMessage,
  sendScheduledMessageNow,
  updateScheduledMessage,
} from "@/utils/messages/scheduled";
import { getEmailAccountWithAi } from "@/utils/user/get";
import prisma from "@/utils/prisma";
import { generateConversationDraft } from "@/utils/messages/reply-draft";

export const runMessageCommandAction = actionClient
  .metadata({ name: "runMessageCommand" })
  .inputSchema(
    z.object({
      command: z.string().trim().min(2).max(12_000).startsWith("/"),
      chatId: z.string().min(1).max(2000),
      title: z.string().max(2000),
      network: z.string().max(200),
      timezone: z.string().min(1).max(120),
      requestId: z.uuid(),
    }),
  )
  .action(async ({ ctx: { userId, emailAccountId, logger }, parsedInput }) => {
    assertBeeperOwner(userId);
    const { command, chatId, title, network, timezone, requestId } =
      parsedInput;
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
    } catch {
      throw new SafeError("Could not determine your time zone.");
    }
    const [existing, continuation] = await Promise.all([
      findScheduledMessage(userId, chatId, requestId),
      prisma.chat.findFirst({
        where: { id: requestId, emailAccountId, deletedAt: null },
        select: { id: true },
      }),
    ]);
    if (existing || continuation)
      return { scheduled: existing, assistantChatId: continuation?.id };
    const user = await getEmailAccountWithAi({ emailAccountId });
    if (!user || user.userId !== userId)
      throw new SafeError("The workspace account is unavailable.");
    let answer = "";
    let reply = "";
    const sourceContext = {
      tab: "messages",
      pathname: `/${emailAccountId}/messages`,
      field: "Reply to conversation",
      timezone,
      capturedAt: new Date().toISOString(),
      selection: { chatId, title, network },
    };
    try {
      const stream = await aiProcessAssistantChat({
        emailAccountId,
        user,
        messages: [
          {
            role: "user",
            content: `${command.slice(1)}\n\n${commandOriginText(sourceContext)}`,
          },
        ],
        messageCommand: {
          timezone,
          schedule: (input) =>
            scheduleConversationMessage({
              ...input,
              id: requestId,
              userId,
              chatId,
              timezone,
            }),
          continueInChat: (text) => {
            reply = text;
          },
        },
        abortSignal: AbortSignal.timeout(90_000),
        logger,
      });
      answer = (await stream.text).trim();
    } catch (error) {
      logger.warn("Message command did not finish", { error });
    }
    const scheduled = await findScheduledMessage(userId, chatId, requestId);
    if (reply) {
      const continuation = await prisma.chat.upsert({
        where: { id: requestId, emailAccountId },
        update: {},
        create: {
          id: requestId,
          emailAccountId,
          name: command.slice(1, 91),
          messages: {
            create: [
              {
                role: "user",
                parts: [{ type: "text", text: command }],
                metadata: { sourceContext },
              },
              {
                role: "assistant",
                parts: [{ type: "text", text: reply }],
                createdAt: new Date(Date.now() + 1),
              },
            ],
          },
        },
        select: { id: true },
      });
      return { assistantChatId: continuation.id, scheduled };
    }
    if (scheduled) return { scheduled };
    if (!answer)
      throw new SafeError("The AI command did not finish. Try it again.");
    return { answer };
  });

export const cancelScheduledMessageAction = actionClientUser
  .metadata({ name: "cancelScheduledMessage" })
  .inputSchema(z.object({ id: z.uuid() }))
  .action(({ ctx: { userId }, parsedInput }) =>
    cancelScheduledMessage(userId, parsedInput.id),
  );

export const sendScheduledMessageNowAction = actionClientUser
  .metadata({ name: "sendScheduledMessageNow" })
  .inputSchema(z.object({ id: z.uuid(), revision: z.iso.datetime() }))
  .action(({ ctx: { userId, logger }, parsedInput }) =>
    sendScheduledMessageNow(
      userId,
      parsedInput.id,
      parsedInput.revision,
      logger,
    ),
  );

export const draftConversationReplyAction = actionClientUser
  .metadata({ name: "draftConversationReply" })
  .inputSchema(
    z.object({
      chatId: z.string().min(1).max(2000),
      command: z.string().max(100).default("/draft"),
      requirements: z.string().max(12_000),
    }),
  )
  .action(({ ctx: { userId }, parsedInput }) =>
    runConfiguredCommand(
      userId,
      parsedInput.command,
      "messages.reply",
      (options) =>
        generateConversationDraft(
          userId,
          parsedInput.chatId,
          parsedInput.requirements,
          options,
        ),
    ),
  );

const scheduledMessageSchema = z.object({
  chatId: z.string().min(1).max(2000),
  id: z.uuid(),
  text: z
    .string()
    .min(1)
    .max(12_000)
    .refine((s) => !!s.trim()),
  timezone: z.string().min(1).max(120),
  when: z.union([
    z.object({ delayMinutes: z.number().int().positive().max(52_596_000) }),
    z.object({ localTime: z.string().length(16) }),
  ]),
});

export const scheduleLaterMessageAction = actionClientUser
  .metadata({ name: "scheduleLaterMessage" })
  .inputSchema(
    scheduledMessageSchema.extend({
      command: z.string().max(100).default("/later"),
      ruleRunId: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .optional(),
    }),
  )
  .action(
    async ({
      ctx: { userId },
      parsedInput: { when, command, ruleRunId, ...data },
    }) => {
      const schedule = () =>
        scheduleConversationMessage({ userId, ...data, ...when });
      if (!ruleRunId)
        return runConfiguredCommand(
          userId,
          command,
          "messages.later",
          schedule,
        );
      // A suggestion from another tab is independent of the user's typed /later binding.
      const run = (await readRuns(userId)).find((r) => r.id === ruleRunId);
      if (
        run?.status !== "draft" ||
        run.action !== "messages.later" ||
        run.draft?.target !== data.chatId ||
        run.draft.scheduleId !== data.id
      )
        throw new SafeError(
          "This scheduled message draft is no longer available.",
        );
      const saved = await schedule();
      if (saved.status === "PENDING" || saved.status === "SENDING")
        await takeDraft(userId, ruleRunId, run.action, false);
      return saved;
    },
  );

export const updateScheduledMessageAction = actionClientUser
  .metadata({ name: "updateScheduledMessage" })
  .inputSchema(
    scheduledMessageSchema.extend({
      revision: z.iso.datetime(),
      when: scheduledMessageSchema.shape.when.optional(),
    }),
  )
  .action(({ ctx: { userId }, parsedInput }) =>
    updateScheduledMessage({ userId, ...parsedInput }),
  );
