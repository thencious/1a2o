import "server-only";
import { getEmailAccountForRuleExecution } from "@/utils/user/get";
import { isFilebotConversationMessage } from "@/utils/filebot/is-filebot-email";
import { conversationMessages } from "@/utils/reply-tracker/thread-status-context";
import type { EmailProvider } from "@/utils/email/types";
import type { Logger } from "@/utils/logger";
import prisma from "@/utils/prisma";
import type { Observed } from "./events";
import { prepareInboxDelivery } from "./mail-intake";
import { mailboxProvider } from "./mail-target";
import type { WorkflowConfig } from "./workspace-store";

// Device polling and provider callbacks enqueue the same observation. Resolve
// the sender and server-side thread again on retry, without saving a session.
export function sentMailSource(
  userId: string,
  book: WorkflowConfig,
  logger: Logger,
  connection?: { mailboxId: string; provider: EmailProvider },
) {
  return async (event: Observed) => {
    const { mailboxId, messageId, threadId, direction } = event.item;
    if (!mailboxId || !messageId || !threadId || direction !== "Outgoing")
      return null;
    const account = await getEmailAccountForRuleExecution({
      emailAccountId: mailboxId,
    });
    if (!account || account.userId !== userId) return null;
    const provider =
      connection?.mailboxId === mailboxId
        ? connection.provider
        : await mailboxProvider(account, logger);
    const history = conversationMessages(
      await provider.getThreadMessages(threadId),
      account.email,
    );
    const message = history.at(-1);
    if (!message || !history.some((m) => m.id === messageId))
      throw new Error("Waiting for the sent message");
    if (
      message.id !== messageId ||
      !provider.isSentMessage(message) ||
      isFilebotConversationMessage({ userEmail: account.email, message })
    )
      return null;
    const records = await prisma.rule.findMany({
      where: { emailAccountId: mailboxId },
      include: { actions: true },
    });
    return prepareInboxDelivery(
      {
        book,
        records,
        history,
        preview: false,
        learning: false,
        skipDraftReplies: true,
        logger,
        delivery: {
          account,
          provider,
          message,
          direction,
          timestamp: new Date(),
        },
      },
      event,
    );
  };
}
