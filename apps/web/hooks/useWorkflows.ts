"use client";
import type { draftKinds } from "@/utils/automation/workspace";
import useSWR from "swr";
import type { RuleFunction } from "@/utils/automation/operation-service";
import type { Domain, ActionGroup } from "@/utils/automation/workspace";
import type { WorkflowConfig, Run } from "@/utils/automation/workspace-store";

export const workflowsUrl = "/api/user/automation/workflows";
async function read<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load workspace automations.");
  return response.json();
}
export function useWorkflows(domain: Domain | undefined) {
  return useSWR(
    domain ? `${workflowsUrl}?domain=${domain}` : null,
    read<WorkflowConfig>,
    {
      keepPreviousData: false,
      refreshInterval: (data) =>
        data?.rules.some((r) => r.promptReview?.state === "pending") ? 1500 : 0,
    },
  );
}
export function useRuleGroups(open: boolean) {
  return useSWR(open ? `${workflowsUrl}?view=groups` : null, read<string[]>, {
    revalidateOnFocus: false,
  });
}
export function useWorkflowHistory(domain: Domain) {
  return useSWR(`${workflowsUrl}?view=history&domain=${domain}`, read<Run[]>, {
    refreshInterval: 10_000,
  });
}
export type RuleDraft = NonNullable<Run["draft"]> &
  Pick<Run, "name" | "id" | "at"> & {
    domain: ActionGroup;
    source: Domain;
    action: (typeof draftKinds)[number];
  };
export function useRuleFunctions(enabled = true) {
  return useSWR(
    enabled ? `${workflowsUrl}?view=functions` : null,
    read<RuleFunction[]>,
    { revalidateOnFocus: false },
  );
}
export function useRuleDrafts() {
  return useSWR(`${workflowsUrl}?view=drafts`, read<RuleDraft[]>, {
    refreshInterval: 20_000,
  });
}
