"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { AgentSurface } from "@/components/WorkspaceSurface";
import {
  useRevealWorkspace,
  useWorkspaceHref,
} from "@/components/WorkspaceRetention";
import { useSidebarAccount } from "@/hooks/useSidebarAccount";
import { prefixPath } from "@/utils/path";
import { AgentsWorkspace } from "./AgentsWorkspace";

export function AgentSlot({ compact = false }: { compact?: boolean }) {
  const { emailAccountId, isAllAccounts } = useSidebarAccount();
  const router = useRouter();
  const reveal = useRevealWorkspace();
  const href = useWorkspaceHref(
    `${prefixPath(emailAccountId, "/agents")}?accountScope=${isAllAccounts ? "all" : "single"}`,
  );
  const open = useCallback(() => {
    if (!reveal?.(href)) router.push(href);
  }, [reveal, router, href]);
  return (
    <AgentSurface.Slot>
      <AgentsWorkspace onOpenAgents={compact ? open : undefined} />
    </AgentSurface.Slot>
  );
}
