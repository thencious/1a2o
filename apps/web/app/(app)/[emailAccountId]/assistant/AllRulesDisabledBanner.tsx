"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SettingsIcon } from "lucide-react";
import { useState } from "react";
import { DismissAlert } from "@/components/workspace/WorkspaceAlerts";
import { Button } from "@/components/ui/button";
import { ActionCard } from "@/components/ui/card";
import { useMailboxRules } from "@/hooks/useMailboxRules";
import { useAccount } from "@/providers/EmailAccountProvider";
import {
  STEP_KEYS,
  getOnboardingStepHref,
} from "@/app/(app)/[emailAccountId]/onboarding/onboardingFlow";

export function AllRulesDisabledBanner() {
  const { emailAccountId } = useAccount();
  const {
    provider: rules,
    hasEnabled,
    isLoading,
    error,
  } = useMailboxRules(emailAccountId);
  const [dismissedAccount, setDismissedAccount] = useState<string>();
  const domain = useSearchParams().get("domain");

  if (domain && domain !== "mail") return null;

  if (isLoading || !rules || dismissedAccount === emailAccountId) return null;

  if (error || hasEnabled) return null;

  return (
    <ActionCard
      className="max-w-full mt-4"
      variant="blue"
      icon={<SettingsIcon className="h-5 w-5" />}
      title="All automations are disabled"
      description="Your AI Assistant isn't processing emails because all automations are disabled. Enable them to get started."
      action={
        <div className="flex items-center gap-2">
          <Button asChild variant="primaryBlack">
            <Link
              href={getOnboardingStepHref(emailAccountId, STEP_KEYS.LABELS, {
                force: true,
              })}
            >
              Set up automations
            </Link>
          </Button>
          <DismissAlert onClick={() => setDismissedAccount(emailAccountId)} />
        </div>
      }
    />
  );
}
