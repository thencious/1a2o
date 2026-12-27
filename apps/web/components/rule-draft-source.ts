import { useRuleDrafts, type RuleDraft } from "@/hooks/useWorkflows";
import { consumeRuleDraftAction } from "@/utils/actions/workspace-rules";
import { getActionErrorMessage } from "@/utils/error";

// The Android Agents build supplies the same contract over the paired channel.
export function useDraftSource(_target: string) {
  const { data, mutate } = useRuleDrafts();
  async function consume(draft: RuleDraft, dismiss: boolean) {
    const result = await consumeRuleDraftAction({
      id: draft.id,
      action: draft.action,
      dismiss,
    });
    if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
  }
  return { data, mutate, consume };
}
