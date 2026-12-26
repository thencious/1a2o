import { isAutomationRule } from "@/utils/rule/scope";
import { useRules } from "./useRules";
import { useWorkflows } from "./useWorkflows";

// Provider rules carry label identities. Imported entries take eligibility
// and actions from the current workflow, including edits made in another tab.
export function useMailboxRules(mailboxId: string) {
  const provider = useRules(mailboxId);
  const workflows = useWorkflows("mail");
  const book = workflows.data;
  const linked = book?.mailOrigins;
  const visible = provider.data?.filter(isAutomationRule);
  const legacy =
    visible?.filter((r) => !linked || !Object.hasOwn(linked, r.id)) ?? [];
  const rules = book?.rules.filter((r) => r.mailboxId === mailboxId) ?? [];
  return {
    provider: visible,
    book,
    rules,
    isLoading: provider.isLoading || workflows.isLoading,
    error: provider.error || workflows.error,
    hasEnabled: legacy.some((r) => r.enabled) || rules.some((r) => r.enabled),
    refresh: () => Promise.all([provider.mutate(), workflows.mutate()]),
  };
}
