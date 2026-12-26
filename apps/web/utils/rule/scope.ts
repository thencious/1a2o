import { SystemType } from "@/generated/prisma/enums";

// Cold screening is a mailbox preference. Its provider record remains available
// to the mail engine, independently of the editable automation rules.
export function isAutomationRule(rule: { systemType?: string | null }) {
  return rule.systemType !== SystemType.COLD_EMAIL;
}

// A nullable column needs an explicit null branch for custom rules.
export const automationRuleScope = {
  OR: [{ systemType: null }, { systemType: { not: SystemType.COLD_EMAIL } }],
};
