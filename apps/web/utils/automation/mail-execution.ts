import "server-only";
import { z } from "zod";
import { runIntegrationAction } from "@/utils/ai/actions";
import { executeAct } from "@/utils/ai/choose-rule/execute";
import { checkHasAccess } from "@/utils/premium/server";
import { SafeError } from "@/utils/error";
import { isIntegrationActionEnabledForUserId } from "@/utils/integration-action.server";
import type { Logger } from "@/utils/logger";
import { getIntegrationToolSpec } from "@/utils/mcp/tool-specs";
import { ensureEmailSendingEnabled } from "@/utils/mail";
import { deliverWebhook } from "@/utils/outbound-webhook/call-webhook";
import prisma from "@/utils/prisma";
import { mailFields, type MailOperation } from "./action-catalog";
import type { Invocation } from "./execute";
import { mailboxActions } from "./mail-options";
import { mailboxProvider, ruleMailbox } from "./mail-target";
import { expand } from "./workspace";
import { hashId, type Run } from "./workspace-store";

export async function executeMailOperation(
  userId: string,
  input: Invocation,
  kind: MailOperation,
  id: string,
  logger: Logger,
): Promise<Pick<Run, "status" | "detail">> {
  const { source, item, action } = input;
  const account = await ruleMailbox(
    userId,
    action.target || (source === "mail" ? item.mailboxId : undefined),
  );
  const enabled = mailboxActions({
    provider: account.account.provider,
    existingActionTypes: [],
    integrationActionsEnabled:
      kind === "mail.integration" &&
      (await isIntegrationActionEnabledForUserId(userId)),
    includeAdvanced: true,
  });
  const {
    name,
    type,
    body: requiresBody,
    channel: chat,
    recipient,
  } = mailFields(kind);
  if (!enabled.includes(kind))
    throw new SafeError(`${name} is unavailable for this mailbox.`);
  const success = {
    status: "done",
    detail: `${name} · ${account.email}`,
  } as const;

  if (kind === "mail.webhook") {
    const { title, text, sender, email, start, end } = item;
    const ok = await deliverWebhook(userId, action.url!, {
      item: { source, title, text, sender, email, start, end },
      executedRule: {
        id,
        reason: input.name,
        automated: !input.manual,
        createdAt: new Date(),
        ruleId: null,
      },
    });
    if (!ok) throw new SafeError("The webhook did not confirm delivery.");
    return success;
  }
  if (kind === "mail.integration") {
    const { name, tool, args } = action.integration!;
    const spec = getIntegrationToolSpec(name, tool);
    if (!spec) throw new SafeError("Choose an integration and action.");
    const result = await runIntegrationAction({
      emailAccount: account,
      logger,
      args: {
        integrationName: name,
        integrationToolName: tool,
        integrationArgs: Object.fromEntries(
          spec.args.map(({ key, control }) => [
            key,
            control.type === "text"
              ? expand(args[key], item)
              : (args[key] ?? ""),
          ]),
        ),
      },
    });
    if (!result.success)
      throw new SafeError(
        result.errorMessage || "This integration could not run.",
      );
    return success;
  }

  const client = await mailboxProvider(account, logger);
  const body = expand(action.text, item);
  if (requiresBody && !body)
    throw new SafeError("The email body is empty for this item.");
  const to = recipient ? addresses(action.recipient, item, true) : undefined;
  const copies =
    kind === "mail.send" ||
    kind === "mail.reply" ||
    kind === "mail.draftReply" ||
    kind === "mail.forward"
      ? { cc: addresses(action.cc, item), bcc: addresses(action.bcc, item) }
      : {};
  if (kind === "mail.send") {
    ensureEmailSendingEnabled();
    const subject = expand(action.title, item)
      .replace(/[\r\n]+/g, " ")
      .slice(0, 500);
    if (!subject || !to)
      throw new SafeError("The email needs a recipient and subject.");
    await client.sendEmail({ to, ...copies, subject, messageText: body });
    return success;
  }
  const messageId = action.target ? action.messageId : item.itemId;
  if (!messageId)
    throw new SafeError("Select an email before running this action.");
  const message = await client.getMessage(messageId);
  if (!message || message.id !== messageId)
    throw new SafeError("The selected email is unavailable.");
  if (
    kind === "mail.digest" &&
    !(await checkHasAccess({ userId, minimumTier: "PLUS_MONTHLY" }))
  )
    throw new SafeError("Email digests require a Plus plan.");

  if (chat) {
    const connected = await prisma.messagingChannel.findFirst({
      where: {
        id: action.channel,
        emailAccountId: account.id,
        isConnected: true,
        routes: { some: { purpose: "RULE_NOTIFICATIONS" } },
      },
      select: { id: true },
    });
    if (!connected)
      throw new SafeError(
        "Choose a connected notification channel for this mailbox.",
      );
  }
  // Persist the same real mail records as inbox rules. The draft, digest and chat
  // services all use this relationship to find the email and track its lifecycle.
  const executedRule = await prisma.executedRule.create({
    data: {
      id: hashId("workspace-mail", userId, id),
      emailAccountId: account.id,
      messageId,
      threadId: message.threadId,
      status: "APPLYING",
      automated: !input.manual,
      reason: input.name,
      actionItems: {
        create: {
          type,
          to,
          ...copies,
          content: body || undefined,
          label: kind === "mail.label" ? action.label : undefined,
          folderId: kind === "mail.move" ? action.folder : undefined,
          messagingChannelId: chat ? action.channel : undefined,
        },
      },
    },
    include: { actionItems: true },
  });
  let skipped = false;
  const result = await executeAct({
    client,
    executedRule,
    emailAccount: account,
    message,
    logger,
    onSkipped: () => {
      skipped = true;
    },
  });
  if (result !== "APPLIED")
    throw new SafeError(`${name} could not be completed. Check Mail history.`);
  if (skipped)
    return { status: "skipped", detail: `${name} skipped by the mailbox.` };
  return success;
}

function addresses(
  template: string | undefined,
  item: Invocation["item"],
  required = false,
) {
  if (!template?.trim() && !required) return;
  const recipients = (template ?? "")
    .split(/[,;]/)
    .map((value) => expand(value, item));
  if (
    !recipients.length ||
    recipients.some((address) => !z.email().safeParse(address).success)
  )
    throw new SafeError("Use valid email recipients separated by commas.");
  return recipients.join(", ");
}
