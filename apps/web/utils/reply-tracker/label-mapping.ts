import { ActionType, type SystemType } from "@/generated/prisma/enums";
import {
  type ConversationStatus,
  isConversationStatusType,
} from "./conversation-status-config";

export type LabelIds = Record<
  ConversationStatus,
  {
    labelId: string | null;
    label: string | null;
  }
>;

type MailboxRule = {
  systemType: SystemType | null;
  actions: { type: ActionType; labelId: string | null; label: string | null }[];
};

// Tracking belongs to the mailbox label, regardless of which rule applied it.
export function replyLabelsFromRules(rules: readonly MailboxRule[]): LabelIds {
  const dbLabels: LabelIds = {
    TO_REPLY: { labelId: null, label: null },
    AWAITING_REPLY: { labelId: null, label: null },
    FYI: { labelId: null, label: null },
    ACTIONED: { labelId: null, label: null },
  };

  for (const rule of rules) {
    if (!isConversationStatusType(rule.systemType)) continue;
    const labelAction = rule.actions.find((a) => a.type === ActionType.LABEL);
    if (labelAction?.labelId || labelAction?.label) {
      dbLabels[rule.systemType] = {
        labelId: labelAction.labelId,
        label: labelAction.label,
      };
    }
  }

  return dbLabels;
}

export function replyLabelFor(
  labels: LabelIds,
  name: string | undefined,
  id?: string | null,
): ConversationStatus | undefined {
  if (!name && !id) return;
  for (const key of Object.keys(labels) as ConversationStatus[]) {
    const target = labels[key];
    if (
      id && target.labelId
        ? id === target.labelId
        : name &&
          target.label &&
          target.label.normalize("NFKC").trim().toLowerCase() ===
            name.normalize("NFKC").trim().toLowerCase()
    )
      return key;
  }
}
