"use client";
import type { draftKinds } from "@/utils/automation/workspace";
import useSWR from "swr";
import type { Domain } from "@/utils/automation/workspace";
import type { WorkflowConfig, Run } from "@/utils/automation/workspace-store";

export const workflowsUrl = "/api/user/automation/workflows";
async function read<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load workspace rules.");
  return response.json();
}
export function useWorkflows(domain: Domain | undefined) {
  return useSWR(
    domain ? `${workflowsUrl}?domain=${domain}` : null,
    read<WorkflowConfig>,
    { keepPreviousData: false },
  );
}
export function useWorkflowHistory(domain: Domain) {
  return useSWR(`${workflowsUrl}?view=history&domain=${domain}`, read<Run[]>, {
    refreshInterval: 10_000,
  });
}
export type RuleDraft = NonNullable<Run["draft"]> &
  Pick<Run, "name" | "id" | "at"> & {
    domain: Domain;
    action: (typeof draftKinds)[number];
  };
export function useRuleDrafts() {
  return useSWR(`${workflowsUrl}?view=drafts`, read<RuleDraft[]>, {
    refreshInterval: 20_000,
  });
}
