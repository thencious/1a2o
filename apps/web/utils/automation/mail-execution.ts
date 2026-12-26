import "server-only";
import { z } from "zod";
import type { EmailProvider } from "@/utils/email/types";
import type { Prisma } from "@/generated/prisma/client";
import type { ParsedMessage, RuleWithActions } from "@/utils/types";
import type { EmailAccountForDrafting } from "@/utils/ai/choose-rule/choose-args";
import {
  serializeMatchReasons,
  type MatchReason,
} from "@/utils/ai/choose-rule/types";
import { getEmailAccountForRuleExecution } from "@/utils/user/get";
import { fetchMessagesAndGenerateDraftWithConfidenceThreshold } from "@/utils/reply-tracker/generate-draft";
import type { LabelIds } from "@/utils/reply-tracker/label-mapping";
import { trackAppliedLabel } from "@/utils/reply-tracker/track-label";
import { providerLabelId } from "./mail-workflows";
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
import { actionMailbox } from "./mail-triggers";
import { expand } from "./workspace";
import {
  mailLabelGroups,
  mailLabelPeers,
  removeMailLabelPeers,
  hasNewerMail,
  withMailLabelLock,
} from "./mail-label-groups";
import { hashId, type Run } from "./workspace-store";

export type MailDelivery = {
  account: EmailAccountForDrafting;
  provider: EmailProvider;
  message: ParsedMessage;
  origin?: RuleWithActions;
  replyLabels?: LabelIds;
  labelIds?: ReadonlyMap<string, string>;
  groupsForDelivery?: () => ReturnType<typeof mailLabelGroups>;
  superseded?: boolean;
  retry?: boolean;
  reasons?: MatchReason[];
  timestamp: Date;
  direction: "Incoming" | "Outgoing";
};

export async function executeMailOperation(
  userId: string,
  input: Invocation,
  kind: MailOperation,
  id: string,
  logger: Logger,
  beforeWrite: (kind?: "replayable") => Promise<void>,
): Promise<Pick<Run, "status" | "detail">> {
  const { source, item, action } = input;
  const delivery =
    !action.target &&
    input.delivery?.account.userId === userId &&
    input.delivery.account.id === item.mailboxId &&
    input.delivery.message.id === item.itemId
      ? input.delivery
      : undefined;
  const account = delivery
    ? { ...delivery.account, account: { provider: delivery.provider.name } }
    : await ruleMailbox(userId, actionMailbox(source, action, item.mailboxId));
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
    await beforeWrite();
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
    await beforeWrite();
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

  const client = delivery?.provider ?? (await mailboxProvider(account, logger));
  const body = expand(action.text, item);
  if (requiresBody && !action.threadDraft && !body)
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
    await beforeWrite();
    await client.sendEmail({ to, ...copies, subject, messageText: body });
    return success;
  }
  const messageId = action.target ? action.messageId : item.itemId;
  if (!messageId)
    throw new SafeError("Select an email before running this action.");
  const message = delivery?.message ?? (await client.getMessage(messageId));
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
  const origin = delivery?.origin;
  const draft =
    kind === "mail.draftReply" && action.threadDraft
      ? await createThreadDraft(account.id, message, client, logger, delivery)
      : undefined;
  if (action.threadDraft && !draft?.draft)
    return {
      status: "skipped",
      detail: "No confident reply draft for this thread.",
    };
  const labelId =
    kind === "mail.label" ? providerLabelId(origin, action.label) : undefined;
  // Persist the same real mail records as inbox rules. The draft, digest and chat
  // services all use this relationship to find the email and track its lifecycle.
  const data = {
    id: hashId("workspace-mail", userId, id),
    emailAccountId: account.id,
    messageId,
    threadId: message.threadId,
    status: "APPLYING",
    automated: !input.manual,
    reason: input.name,
    ruleId: origin?.id,
    matchMetadata: serializeMatchReasons(delivery?.reasons),
    createdAt: delivery?.timestamp,
    actionItems: {
      create: {
        type,
        to,
        ...copies,
        content: draft?.draft || body || undefined,
        ...(draft && {
          draftModelProvider: draft.attribution?.provider,
          draftModelName: draft.attribution?.modelName,
          draftPipelineVersion: draft.attribution?.pipelineVersion,
          draftContextMetadata: draft.draftContextMetadata
            ? (draft.draftContextMetadata as Prisma.InputJsonValue)
            : undefined,
          selectedAttachments: draft.attachments
            ? (draft.attachments as Prisma.InputJsonValue)
            : undefined,
        }),
        labelId,
        label: kind === "mail.label" ? action.label : undefined,
        folderId: kind === "mail.move" ? action.folder : undefined,
        messagingChannelId: chat ? action.channel : undefined,
      },
    },
  } satisfies Prisma.ExecutedRuleUncheckedCreateInput;
  // Adding a label is a set operation. Reuse its exact persisted target and
  // action ID on retry. Never upsert a send, a provider draft or an archive.
  const setLabel = kind === "mail.label" && !!input.background;
  const peers =
    kind === "mail.label" && action.label
      ? mailLabelPeers(
          await (delivery?.groupsForDelivery?.() ??
            mailLabelGroups(userId, account.id)),
          action.label,
          delivery?.labelIds,
        )
      : undefined;
  if (peers)
    return withMailLabelLock(userId, account.id, message.threadId, apply);
  return apply();

  async function apply(): Promise<Pick<Run, "status" | "detail">> {
    if (
      peers &&
      !action.target &&
      !input.manual &&
      (delivery?.superseded ||
        ((delivery?.retry || !delivery) &&
          hasNewerMail(
            message,
            await client.getThreadMessages(message.threadId),
          )))
    ) {
      return {
        status: "skipped",
        detail: "A newer message is already in this thread.",
      };
    }
    await beforeWrite(setLabel ? "replayable" : undefined);
    const include = { actionItems: true } as const;
    const executedRule = setLabel
      ? await prisma.executedRule.upsert({
          where: { id: data.id },
          create: data,
          update: {},
          include,
        })
      : await prisma.executedRule.create({ data, include });
    const [saved] = executedRule.actionItems;
    if (
      setLabel &&
      (executedRule.emailAccountId !== account.id ||
        executedRule.messageId !== messageId ||
        executedRule.actionItems.length !== 1 ||
        saved?.type !== "LABEL" ||
        saved.label !== action.label)
    )
      throw new SafeError(
        "The saved label target changed. Check Mail history.",
      );
    // A provider write can succeed before thread tracking or local checkpointing.
    // Never repeat an already acknowledged provider request.
    let skipped = saved?.executionStatus === "SKIPPED";
    const acknowledged =
      skipped ||
      saved?.executionStatus === "SUCCEEDED" ||
      (saved?.executionStatus == null && executedRule.status === "APPLIED");
    if (setLabel && acknowledged) {
      if (executedRule.status !== "APPLIED")
        await prisma.executedRule.update({
          where: { id: executedRule.id },
          data: { status: "APPLIED" },
        });
    } else {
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
        throw new SafeError(
          `${name} could not be completed. Check Mail history.`,
        );
    }
    if (skipped)
      return { status: "skipped", detail: `${name} skipped by the mailbox.` };
    if (kind === "mail.label" && action.label) {
      const winner = {
        label: action.label,
        labelId: saved?.labelId ?? labelId,
      };
      // Also run after an acknowledged add on retry. Cleanup is an idempotent
      // set operation and must finish before the invocation is committed.
      if (peers)
        await removeMailLabelPeers({
          provider: client,
          threadId: message.threadId,
          winner,
          peers,
        });
      await trackAppliedLabel({
        emailAccountId: account.id,
        message,
        ...winner,
        replyLabels: delivery?.replyLabels,
      });
    }
    return success;
  }
}

async function createThreadDraft(
  emailAccountId: string,
  message: ParsedMessage,
  client: EmailProvider,
  logger: Logger,
  delivery?: MailDelivery,
) {
  const account =
    delivery?.account ??
    (await getEmailAccountForRuleExecution({ emailAccountId }));
  if (!account) throw new SafeError("Choose a connected mailbox.");
  return fetchMessagesAndGenerateDraftWithConfidenceThreshold(
    account,
    message.threadId,
    client,
    undefined,
    logger,
    account.draftReplyConfidence,
    delivery?.origin?.id,
  );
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
