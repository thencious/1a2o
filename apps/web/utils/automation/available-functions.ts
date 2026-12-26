import "server-only";
import { z } from "zod";
import { registerFunctions } from "@/utils/app-functions";
import { zenroRegistry } from "@/utils/ai/assistant/zenro-registry";
import type { Logger } from "@/utils/logger";
import { SafeError } from "@/utils/error";
import { combineContactsSchema } from "@/utils/actions/combine-contacts.validation";
import { combineDirectoryContacts } from "@/utils/contacts/manual-combine";
import {
  combineConversations,
  combineConversationsSchema,
} from "@/utils/messages/combine-conversations";
import {
  findScheduledMessage,
  listScheduledMessages,
  updateScheduledMessage,
  cancelScheduledMessage,
  sendScheduledMessageNow,
} from "@/utils/messages/scheduled";
import { resolveMessageSendTime } from "@/utils/messages/scheduled-time";
import { ruleMailbox, mailboxProvider } from "./mail-target";
import { respondToCalendarInvitationBody } from "@/utils/actions/calendar-invitation.validation";
import { respondToCalendarInvitation } from "@/utils/calendar/invitations/service";
import {
  scheduleEmailBody,
  scheduledEmailIdBody,
} from "@/utils/actions/scheduled-email.validation";
import {
  cancelScheduledEmail,
  cancelEmailReminder,
  scheduleEmail,
} from "@/utils/scheduled-email/service";
import { getUpcomingData } from "@/utils/scheduled-email/upcoming";
import { escapeHtml } from "@/utils/string";

// Start with the app's existing service catalog. These additional operations
// require a reviewed rule, so they don't broaden Chat or MCP permissions.
export function availableFunctions(userId: string, logger: Logger) {
  const { registry, add } = registerFunctions(zenroRegistry(userId, logger));
  add(
    "contacts.combine",
    "contacts",
    "Merge the selected contacts and retain all linked profiles and their unique details.",
    true,
    combineContactsSchema,
    ({ contactKeys }) => combineDirectoryContacts(userId, contactKeys),
  );
  add(
    "messages.combine",
    "messages",
    "Combine conversations into one thread, optionally merging their contacts.",
    true,
    combineConversationsSchema,
    (input) => combineConversations(userId, input),
  );

  const chat = z.object({ chatId: z.string().min(1).max(2048) });
  const scheduled = chat.extend({ id: z.uuid(), revision: z.iso.datetime() });
  const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  const timezone = z.string().min(1).max(120);
  add(
    "messages.scheduled",
    "messages",
    "Find queued messages in this conversation, earliest first. Each item includes its ID, text and revision.",
    false,
    chat,
    async ({ chatId }) => {
      const rows = await listScheduledMessages(userId, chatId);
      return {
        items: rows.map((row) => ({
          ...row,
          revision: row.updatedAt.toISOString(),
        })),
      };
    },
  );
  async function selected(input: z.infer<typeof scheduled>) {
    const row = await findScheduledMessage(userId, input.chatId, input.id);
    if (
      !row ||
      row.updatedAt.toISOString() !== input.revision ||
      row.status !== "PENDING"
    )
      throw new SafeError(
        "The scheduled message changed or is no longer waiting. Check the conversation.",
      );
    return row;
  }
  add(
    "messages.updateScheduled",
    "messages",
    "Edit a queued message's text, delivery time or both. Use the ID and revision from Scheduled.",
    true,
    scheduled.extend({
      text: z
        .string()
        .max(12_000)
        .refine((s) => !!s.trim())
        .optional(),
      localTime: localTime.optional(),
      timezone,
    }),
    async (input) => {
      if (!input.localTime && !input.text)
        throw new SafeError("Provide new text or a new time for this message.");
      const row = await selected(input);
      const saved = await updateScheduledMessage({
        userId,
        chatId: input.chatId,
        id: input.id,
        revision: input.revision,
        text: input.text ?? row.text,
        timezone: input.timezone,
        when: input.localTime ? { localTime: input.localTime } : undefined,
      });
      return { ...saved, revision: saved.updatedAt.toISOString() };
    },
  );
  add(
    "messages.cancelScheduled",
    "messages",
    "Cancel a specific queued message using its ID and revision from Scheduled.",
    true,
    scheduled,
    (input) => cancelScheduledMessage(userId, input.id, input),
  );
  add(
    "messages.sendScheduledNow",
    "messages",
    "Send a queued message immediately using its ID and revision from Scheduled.",
    true,
    scheduled,
    async (input) => {
      await selected(input);
      const sent = await sendScheduledMessageNow(
        userId,
        input.id,
        input.revision,
        logger,
      );
      if (sent.result !== "submitted")
        throw new SafeError(
          "The message was not submitted. Check its status before retrying.",
        );
      return sent;
    },
  );

  const mailbox = z.object({ emailAccountId: z.string().min(1) });
  const message = mailbox.extend({ messageId: z.string().min(1) });
  const provider = async (id: string) =>
    mailboxProvider(await ruleMailbox(userId, id), logger);
  add(
    "mail.updateThread",
    "mail",
    "Restore a conversation or change its read status using the selected email.",
    true,
    message.extend({
      operation: z.enum(["unarchive", "untrash", "markUnread", "markRead"]),
    }),
    async (input) => {
      const client = await provider(input.emailAccountId);
      const found = await client.getMessage(input.messageId);
      if (!found?.threadId || found.id !== input.messageId)
        throw new SafeError("The selected email is unavailable.");
      if (input.operation === "unarchive")
        await client.unarchiveThread(found.threadId);
      else if (input.operation === "untrash")
        await client.untrashThread(found.threadId);
      else
        await client.markReadThread(
          found.threadId,
          input.operation === "markRead",
        );
      return { id: found.id, threadId: found.threadId };
    },
  );
  add(
    "mail.createLabel",
    "mail",
    "Create a mailbox label.",
    true,
    mailbox.extend({
      name: z.string().trim().min(1).max(225),
      description: z.string().optional(),
    }),
    async (input) =>
      (await provider(input.emailAccountId)).createLabel(
        input.name,
        input.description,
      ),
  );
  add(
    "mail.respondToInvitation",
    "mail",
    "Accept, decline or tentatively accept the meeting invitation in an email.",
    true,
    mailbox.extend(respondToCalendarInvitationBody.shape),
    async ({ emailAccountId, messageId, response }) => {
      const account = await ruleMailbox(userId, emailAccountId);
      return respondToCalendarInvitation({
        emailAccountId,
        email: account.email,
        emailProvider: await mailboxProvider(account, logger),
        messageId,
        response,
        logger,
      });
    },
  );
  add(
    "mail.schedule",
    "mail",
    "Schedule a new email to one recipient at a future local time, with an optional follow-up reminder.",
    true,
    mailbox.extend({
      requestId: z.uuid(),
      recipient: z.email(),
      title: z.string().trim().min(1),
      text: z.string().min(1),
      localTime,
      timezone,
      reminderTime: localTime.optional(),
    }),
    async (input) => {
      const account = await ruleMailbox(userId, input.emailAccountId);
      const toInstant = (value: string) =>
        resolveMessageSendTime(value, input.timezone).toISOString();
      const payload = scheduleEmailBody.parse({
        clientMutationId: input.requestId,
        threadId: null,
        messageIds: [],
        sendAt: toInstant(input.localTime),
        remindAt: input.reminderTime ? toInstant(input.reminderTime) : null,
        email: {
          to: input.recipient,
          subject: input.title,
          messageHtml: escapeHtml(input.text).replace(/\r?\n/g, "<br>"),
        },
      });
      const saved = await scheduleEmail(account.id, payload);
      return { id: saved.id, sendAt: saved.sendAt };
    },
  );
  add(
    "mail.scheduled",
    "mail",
    "List upcoming email deliveries in this mailbox, earliest first, without downloading bodies or attachments.",
    false,
    mailbox,
    async ({ emailAccountId }) => {
      const account = await ruleMailbox(userId, emailAccountId);
      const { scheduledEmails } = await getUpcomingData(account.id);
      return { items: scheduledEmails };
    },
  );
  const queuedEmail = mailbox.extend(scheduledEmailIdBody.shape);
  add(
    "mail.cancelScheduled",
    "mail",
    "Cancel an email awaiting delivery in this mailbox.",
    true,
    queuedEmail,
    async (input) =>
      cancelScheduledEmail(
        (await ruleMailbox(userId, input.emailAccountId)).id,
        input.id,
      ),
  );
  add(
    "mail.cancelReminder",
    "mail",
    "Cancel a follow-up reminder in this mailbox.",
    true,
    queuedEmail,
    async (input) =>
      cancelEmailReminder(
        (await ruleMailbox(userId, input.emailAccountId)).id,
        input.id,
      ),
  );
  return registry;
}
