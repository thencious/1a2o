"use client";

import { useMemo } from "react";
import { useWorkflows } from "./useWorkflows";
import {
  triggerDomain,
  type Domain,
  type Workflow,
} from "@/utils/automation/workspace";
import type { WorkflowConfig } from "@/utils/automation/workspace-store";

// A partial list must never turn a local command into an AI request (or
// turn either one into an outgoing message). Keep each book's own revision.
function bindings(local: WorkflowConfig | undefined, shared: WorkflowConfig) {
  return {
    rules: [...(local?.rules ?? []), ...shared.rules],
    owner: (rule: Workflow) =>
      triggerDomain(rule.trigger) === "all" ? shared : local,
  };
}

export function useCommandBindings(domain?: Domain) {
  const tab = domain === "all" ? undefined : domain;
  const local = useWorkflows(tab);
  const shared = useWorkflows("all");
  const ready = useMemo(
    () =>
      shared.data && (!tab || local.data)
        ? bindings(local.data, shared.data)
        : undefined,
    [tab, local.data, shared.data],
  );
  async function load(refresh = false) {
    if (!refresh && ready) return ready;
    const [book, all] = await Promise.all([
      tab && (refresh || !local.data) ? local.mutate() : local.data,
      refresh || !shared.data ? shared.mutate() : shared.data,
    ]);
    return all && (!tab || book) ? bindings(book, all) : undefined;
  }
  return { ready, load };
}
