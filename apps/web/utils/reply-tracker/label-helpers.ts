import { removeMailLabelPeers } from "@/utils/automation/mail-label-groups";
import type { EmailProvider, EmailLabel } from "@/utils/email/types";
import type { Logger } from "@/utils/logger";
import prisma from "@/utils/prisma";
import { ActionType } from "@/generated/prisma/enums";
import {
  CONVERSATION_STATUS_TYPES,
  type ConversationStatus,
} from "./conversation-status-config";
import { getRuleLabel } from "@/utils/rule/consts";
import { labelMessageAndSync } from "@/utils/label.server";
import { logReplyTrackerError } from "./error-logging";

import { replyLabelsFromRules, type LabelIds } from "./label-mapping";
export type { LabelIds } from "./label-mapping";

// Provider-only installations have no editable workflow book. Adapt their
// saved mappings at the boundary, then use the same safe label operation.
export async function applyProviderLabelGroup({
  emailAccountId,
  threadId,
  systemType,
  provider,
  dbLabels,
  providerLabels,
  logger,
}: {
  emailAccountId: string;
  threadId: string;
  systemType: ConversationStatus;
  provider: EmailProvider;
  dbLabels?: LabelIds;
  providerLabels?: EmailLabel[];
  logger: Logger;
}) {
  const labels = dbLabels ?? (await getLabelsFromDb(emailAccountId));
  const reference = (type: ConversationStatus) => ({
    label: labels[type].label || getRuleLabel(type),
    labelId: labels[type].labelId,
  });
  try {
    await removeMailLabelPeers({
      provider,
      threadId,
      providerLabels,
      winner: reference(systemType),
      peers: (Object.keys(labels) as ConversationStatus[])
        .filter((type) => type !== systemType)
        .map(reference),
    });
    return true;
  } catch (error) {
    await logReplyTrackerError({
      logger,
      emailAccountId,
      scope: "label-helpers",
      message: "Failed to remove conflicting thread labels",
      operation: "remove-group-labels",
      error,
    });
    return false;
  }
}

export async function applyThreadStatusLabel({
  emailAccountId,
  threadId,
  messageId,
  systemType,
  provider,
  logger,
}: {
  emailAccountId: string;
  threadId: string;
  messageId: string;
  systemType: ConversationStatus;
  provider: EmailProvider;
  logger: Logger;
}): Promise<void> {
  const [dbLabels, providerLabels] = await fetchThreadStatusLabels({
    emailAccountId,
    provider,
  });

  const addLabel = async (): Promise<boolean> => {
    let targetLabel = dbLabels[systemType];

    // If we don't have labelId from DB, fetch/create it
    if (!targetLabel.labelId) {
      const label =
        providerLabels.find((l) => l.name === getRuleLabel(systemType)) ||
        (await provider.createLabel(getRuleLabel(systemType)));
      if (label) {
        targetLabel = {
          labelId: label.id,
          label: label.name,
        };
      }
    }

    // Must have labelId to proceed
    if (!targetLabel.labelId) {
      logger.error("Failed to get or create target label", {
        systemType,
        labelName: getRuleLabel(systemType),
      });
      return false;
    }

    try {
      await labelMessageAndSync({
        provider,
        messageId,
        labelId: targetLabel.labelId,
        labelName: targetLabel.label,
        emailAccountId,
        logger,
      });
      return true;
    } catch (error) {
      await logReplyTrackerError({
        logger,
        emailAccountId,
        scope: "label-helpers",
        message: "Failed to apply thread status label",
        operation: "apply-thread-status-label",
        error,
        context: {
          labelId: targetLabel.labelId,
          labelName: targetLabel.label,
        },
      });
      return false;
    }
  };

  // Sequential: Outlook rewrites the whole category list per message, so
  // overlapping writes to the same message conflict or lose a change.
  const addedTargetLabel = await addLabel();
  const removedConflicts =
    addedTargetLabel &&
    (await applyProviderLabelGroup({
      emailAccountId,
      threadId,
      systemType,
      provider,
      dbLabels,
      providerLabels,
      logger,
    }));

  if (!removedConflicts || !addedTargetLabel) {
    logger.warn("Thread status label application completed with errors", {
      removedConflicts,
      addedTargetLabel,
    });
    return;
  }

  logger.info("Thread status label applied successfully");
}

export async function getLabelsFromDb(
  emailAccountId: string,
): Promise<LabelIds> {
  const rules = await prisma.rule.findMany({
    where: {
      emailAccountId,
      systemType: { in: CONVERSATION_STATUS_TYPES },
    },
    select: {
      systemType: true,
      actions: {
        where: { type: ActionType.LABEL },
        select: { type: true, labelId: true, label: true },
      },
    },
  });

  return replyLabelsFromRules(rules);
}

async function fetchThreadStatusLabels({
  emailAccountId,
  provider,
  dbLabels,
  providerLabels,
}: {
  emailAccountId: string;
  provider: EmailProvider;
  dbLabels?: LabelIds;
  providerLabels?: EmailLabel[];
}): Promise<[LabelIds, EmailLabel[]]> {
  return Promise.all([
    dbLabels ?? getLabelsFromDb(emailAccountId),
    providerLabels ?? provider.getLabels({ includeHidden: true }),
  ]);
}
