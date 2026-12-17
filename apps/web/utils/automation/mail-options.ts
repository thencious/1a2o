import { env } from "@/env";
import { ActionType, SystemType } from "@/generated/prisma/enums";
import {
  getAvailableActionsForRuleEditor,
  getExtraAvailableActionsForRuleEditor,
} from "@/utils/ai/rule/action-availability";
import { isDeleteEmailActionEnabled } from "@/utils/delete-email-action";
import { mailKinds, mailOperations } from "./action-catalog";

type Capabilities = {
  provider: string;
  existingActionTypes: ActionType[];
  integrationActionsEnabled: boolean;
  systemType?: SystemType | null;
  includeAdvanced?: boolean;
};

export function mailboxActions({
  provider,
  existingActionTypes,
  integrationActionsEnabled,
  systemType,
  includeAdvanced = false,
}: Capabilities) {
  const supported = new Set<ActionType>([
    ...getAvailableActionsForRuleEditor({ provider, existingActionTypes }),
    ...getExtraAvailableActionsForRuleEditor({
      existingActionTypes,
      integrationActionsEnabled,
    }),
  ]);
  if (
    isDeleteEmailActionEnabled() ||
    existingActionTypes.includes(ActionType.DELETE)
  )
    supported.add(ActionType.DELETE);
  if (
    ((includeAdvanced || systemType === SystemType.COLD_EMAIL) &&
      env.NEXT_PUBLIC_IS_RESEND_CONFIGURED) ||
    existingActionTypes.includes(ActionType.NOTIFY_SENDER)
  )
    supported.add(ActionType.NOTIFY_SENDER);
  if (!includeAdvanced || !env.NEXT_PUBLIC_DIGEST_ENABLED)
    supported.delete(ActionType.DIGEST);
  if (includeAdvanced) {
    supported.add(ActionType.NOTIFY_MESSAGING_CHANNEL);
    if (supported.has(ActionType.DRAFT_EMAIL))
      supported.add(ActionType.DRAFT_MESSAGING_CHANNEL);
  }
  return mailKinds.filter((k) => supported.has(mailOperations[k].type));
}
