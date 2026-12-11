"use client";
import { useWorkspaceNavigation } from "@/components/WorkspaceRetention";
import { useMemo } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  useCleanerEnabled,
  useIntegrationsEnabled,
  useMeetingBriefsEnabled,
  useMeetingRecorderEnabled,
} from "@/hooks/useFeatureFlags";
import { useAccount } from "@/providers/EmailAccountProvider";
import { workspaceNavigation } from "@/utils/workspace/navigation";
import { isGoogleProvider } from "@/utils/email/provider-types";
import { env } from "@/env";
import { TEAM_HREF, useTeamNav } from "@/components/team-comments/use-team-nav";
export function useNavigation() {
  const rememberedHref = useWorkspaceNavigation();
  const cleaner = useCleanerEnabled();
  const briefs = useMeetingBriefsEnabled();
  const meetings = useMeetingRecorderEnabled();
  const integrations = useIntegrationsEnabled();
  const { hasTeam, unreadCount } = useTeamNav();
  const { emailAccount, emailAccountId, provider } = useAccount();
  const accountId = emailAccount?.id || emailAccountId;
  const accountScope = useSearchParams().get("accountScope");
  const pathname = usePathname();
  const scope =
    accountScope === "all" ||
    (!pathname.includes("/mail") && accountScope !== "single")
      ? "all"
      : "single";
  return useMemo(
    () =>
      workspaceNavigation({
        accountId,
        scope,
        rememberedHref,
        meetings: Boolean(meetings),
        briefs: Boolean(briefs),
        attachments: env.NEXT_PUBLIC_SMART_FILING_ENABLED !== false,
        integrations: Boolean(integrations),
        team: hasTeam
          ? { path: TEAM_HREF, unread: unreadCount ?? undefined }
          : undefined,
        deepClean: Boolean(isGoogleProvider(provider) && cleaner),
      }),
    [
      accountId,
      scope,
      rememberedHref,
      meetings,
      briefs,
      integrations,
      hasTeam,
      unreadCount,
      provider,
      cleaner,
    ],
  );
}
