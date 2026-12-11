"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SettingsIcon } from "lucide-react";
import { useState } from "react";
import { AppBannerDismissButton } from "@/app/(app)/AppAlertBanner";
import { Button } from "@/components/ui/button";
import { ActionCard } from "@/components/ui/card";
import { useRules } from "@/hooks/useRules";
import { useAccount } from "@/providers/EmailAccountProvider";
import {
  STEP_KEYS,
  getOnboardingStepHref,
} from "@/app/(app)/[emailAccountId]/onboarding/onboardingFlow";

export function AllRulesDisabledBanner() {
  const { data: rules, isLoading } = useRules();
  const { emailAccountId } = useAccount();
  const [dismissedAccount, setDismissedAccount] = useState<string>();
  const domain = useSearchParams().get("domain");

  if (domain && domain !== "mail") return null;

  if (isLoading || !rules || dismissedAccount === emailAccountId) return null;

  const allRulesDisabled = rules.every((rule) => !rule.enabled);

  if (!allRulesDisabled) return null;

  return (
    <ActionCard
      className="max-w-full mt-4"
      variant="blue"
      icon={<SettingsIcon className="h-5 w-5" />}
      title="All rules are disabled"
      description="Your AI Assistant isn't processing emails because all rules are disabled. Enable them to get started."
      action={
        <div className="flex items-center gap-2">
          <Button asChild variant="primaryBlack">
            <Link
              href={getOnboardingStepHref(emailAccountId, STEP_KEYS.LABELS, {
                force: true,
              })}
            >
              Set up rules
            </Link>
          </Button>
          <AppBannerDismissButton
            onClick={() => setDismissedAccount(emailAccountId)}
          />
        </div>
      }
    />
  );
}
