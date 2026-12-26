import { isAutomationRule } from "./scope";
import { SystemType } from "@/generated/prisma/enums";
import { CONVERSATION_STATUS_TYPES } from "@/utils/reply-tracker/conversation-status-config";
import { isOptInSystemType } from "@/utils/rule/consts";

// Incoming mail checks cold outreach before category matching. A tracked
// conversation can still change status, even if no ordinary category matched.
const categories: SystemType[] = [
  SystemType.COLD_EMAIL,
  SystemType.NEWSLETTER,
  SystemType.MARKETING,
  SystemType.CALENDAR,
  SystemType.RECEIPT,
  SystemType.NOTIFICATION,
  SystemType.OTP,
];
export const SYSTEM_RULE_ORDER = [...categories, ...CONVERSATION_STATUS_TYPES];

type SortableRule = {
  enabled?: boolean | null;
  systemType?: string | null;
  name: string;
  instructions?: string | null;
};

/** Opt-in system rules stay off the Rules list until the user turns them on. */
export function shouldShowSystemRule(
  systemType: SystemType,
  existing?: { enabled?: boolean | null } | null,
) {
  if (!isAutomationRule({ systemType })) return false;
  if (!isOptInSystemType(systemType)) return true;
  return existing?.enabled === true;
}

export function sortRulesByCanonicalOrder<T extends SortableRule>(
  rules: readonly T[],
): T[] {
  return [...rules].sort((a, b) => {
    const enabledCompare =
      Number(Boolean(b.enabled)) - Number(Boolean(a.enabled));
    if (enabledCompare !== 0) return enabledCompare;

    const systemOrderCompare =
      getSystemRuleOrderIndex(a.systemType) -
      getSystemRuleOrderIndex(b.systemType);
    if (systemOrderCompare !== 0) return systemOrderCompare;

    const nameCompare = a.name.localeCompare(b.name, undefined, {
      sensitivity: "base",
    });
    if (nameCompare !== 0) return nameCompare;

    return (a.instructions ?? "").localeCompare(
      b.instructions ?? "",
      undefined,
      {
        sensitivity: "base",
      },
    );
  });
}

function getSystemRuleOrderIndex(systemType?: string | null) {
  const index = SYSTEM_RULE_ORDER.indexOf(systemType as SystemType);
  // Custom categories run after the built-in categories, before thread status.
  if (index < 0) return categories.length;
  return index < categories.length ? index : index + 1;
}
