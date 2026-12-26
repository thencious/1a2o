"use client";

import { useCallback } from "react";
import { Toggle } from "@/components/Toggle";
import { enableDraftRepliesAction } from "@/utils/actions/rule";
import { toastError } from "@/components/Toast";
import { useAccount } from "@/providers/EmailAccountProvider";
import { useMailboxRules } from "@/hooks/useMailboxRules";
import { getActionErrorMessage } from "@/utils/error";
import { ActionType, SystemType } from "@/generated/prisma/enums";
import { LoadingContent } from "@/components/LoadingContent";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingCard } from "@/components/SettingCard";

export function DraftReplies() {
  const { enabled, toggleDraftReplies, loading, error } = useDraftReplies();

  const handleToggle = useCallback(
    async (enable: boolean) => {
      try {
        await toggleDraftReplies(enable);
      } catch (error) {
        toastError({
          description: `There was an error: ${error instanceof Error ? error.message : "Unknown error"}`,
        });
      }
    },
    [toggleDraftReplies],
  );

  return (
    <SettingCard
      title="Auto draft replies"
      description="Automatically draft replies written in your tone to emails needing a reply."
      right={
        <LoadingContent
          loading={loading}
          error={error}
          loadingComponent={<Skeleton className="h-8 w-32" />}
        >
          <Toggle
            name="draft-replies"
            enabled={enabled}
            onChange={handleToggle}
          />
        </LoadingContent>
      }
    />
  );
}

export function useDraftReplies() {
  const { emailAccountId } = useAccount();
  const { provider, book, rules, isLoading, error, refresh } =
    useMailboxRules(emailAccountId);
  const original = provider?.find((r) => r.systemType === SystemType.TO_REPLY);
  const linked =
    original && book?.mailOrigins?.[original.id] === emailAccountId;
  const rule = rules.find((r) => r.id === original?.id);
  const enabled = linked
    ? !!rule?.enabled &&
      rule.actions.some((a) => a.kind === "mail.draftReply" && !a.target)
    : !!original?.actions.some((a) => a.type === ActionType.DRAFT_EMAIL);
  const toggleDraftReplies = async (enable: boolean) => {
    const result = await enableDraftRepliesAction(emailAccountId, { enable });
    if (result?.serverError || result?.validationErrors)
      throw new Error(getActionErrorMessage(result));
    await refresh();
  };
  return { enabled, toggleDraftReplies, loading: isLoading, error };
}
