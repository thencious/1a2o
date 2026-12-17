import type { ExecutedAction, ExecutedRule } from "@/generated/prisma/client";
import { ExecutedRuleStatus } from "@/generated/prisma/enums";

type Action = Pick<ExecutedAction, "id" | "type"> &
  Partial<Omit<ExecutedAction, "id" | "type" | "executedRuleId">>;

export function pendingRule({
  actionItems,
  ...rule
}: Pick<
  ExecutedRule,
  "id" | "threadId" | "messageId" | "ruleId" | "emailAccountId" | "reason"
> & {
  createdAt?: Date;
  actionItems: Action[];
}): ExecutedRule & { actionItems: ExecutedAction[] } {
  return {
    createdAt: new Date(),
    updatedAt: new Date(),
    automated: true,
    matchMetadata: null,
    status: ExecutedRuleStatus.APPLYING,
    ...rule,
    actionItems: actionItems.map((item) => ({
      executedRuleId: rule.id,
      createdAt: new Date(),
      updatedAt: new Date(),
      executionStatus: null,
      executionStartedAt: null,
      executedAt: null,
      executionError: null,
      sentMessageIds: [],
      messagingChannelId: null,
      messagingMessageId: null,
      messagingMessageSentAt: null,
      messagingMessageStatus: null,
      label: null,
      labelId: null,
      subject: null,
      content: null,
      to: null,
      cc: null,
      bcc: null,
      url: null,
      folderName: null,
      folderId: null,
      staticAttachments: null,
      selectedAttachments: null,
      integrationName: null,
      integrationToolName: null,
      integrationArgs: null,
      draftId: null,
      draftStatus: null,
      wasDraftSent: null,
      draftModelProvider: null,
      draftModelName: null,
      draftPipelineVersion: null,
      draftContextMetadata: null,
      ...item,
    })),
  };
}
