import { retainWorkspacePage } from "@/components/retain-workspace-page";
import { Suspense } from "react";
import { SparklesIcon } from "lucide-react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import prisma from "@/utils/prisma";
import { PermissionsCheck } from "@/app/(app)/[emailAccountId]/PermissionsCheck";
import { EmailLabelsProvider } from "@/providers/EmailLabelsProvider";
import { ASSISTANT_ONBOARDING_COOKIE } from "@/utils/cookies";
import { checkUserOwnsEmailAccount } from "@/utils/email-account";
import { AIChatButton } from "@/app/(app)/[emailAccountId]/assistant/AIChatButton";
import { AllRulesDisabledBanner } from "@/app/(app)/[emailAccountId]/assistant/AllRulesDisabledBanner";
import { PageWrapper } from "@/components/PageWrapper";
import { PageHeader } from "@/components/PageHeader";
import { DismissibleVideoCard } from "@/components/VideoCard";
import {
  STEP_KEYS,
  getOnboardingStepHref,
} from "@/app/(app)/[emailAccountId]/onboarding/onboardingFlow";
import { AutomationTabs } from "@/app/(app)/[emailAccountId]/automation/AutomationTabs";

export const maxDuration = 300; // Applies to the actions

async function AutomationPage({
  params,
  searchParams,
}: {
  params: Promise<{ emailAccountId: string }>;
  searchParams: Promise<{ domain?: string }>;
}) {
  const { emailAccountId } = await params;
  const { domain } = await searchParams;
  await checkUserOwnsEmailAccount({ emailAccountId });

  // onboarding redirect
  const cookieStore = await cookies();
  const viewedOnboarding =
    cookieStore.get(ASSISTANT_ONBOARDING_COOKIE)?.value === "true";

  if (!viewedOnboarding && (!domain || domain === "mail")) {
    const hasRule = await prisma.rule.findFirst({
      where: { emailAccountId },
      select: { id: true },
    });

    if (!hasRule) {
      redirect(getOnboardingStepHref(emailAccountId, STEP_KEYS.LABELS));
    }
  }

  return (
    <EmailLabelsProvider>
      <Suspense>
        <PageWrapper>
          <AutomationTabs
            mailHeader={
              <>
                <PermissionsCheck />
                <div className="flex items-center justify-between">
                  <div>
                    <PageHeader
                      title="Rules"
                      video={{
                        title: "Getting started with AI Personal Assistant",
                        description:
                          "Learn how to use the AI Personal Assistant to automatically label, archive, and more.",
                        muxPlaybackId:
                          "TYo3SIMdhg008x022H79400CxeRSiB6mLyuwHx8Szc00Rec",
                      }}
                    />
                  </div>

                  <div className="ml-4">
                    <AIChatButton />
                  </div>
                </div>

                <AllRulesDisabledBanner />

                <DismissibleVideoCard
                  className="my-4"
                  icon={<SparklesIcon className="h-5 w-5" />}
                  title="Getting started with AI Assistant"
                  description="Learn how to use the AI Assistant to automatically label, archive, and more."
                  muxPlaybackId="TYo3SIMdhg008x022H79400CxeRSiB6mLyuwHx8Szc00Rec"
                  storageKey="ai-assistant-onboarding-video"
                  videoAnalytics={{
                    page: "automation",
                    surface: "dismissible_card",
                  }}
                />
              </>
            }
          />
        </PageWrapper>
      </Suspense>
    </EmailLabelsProvider>
  );
}

export default retainWorkspacePage(AutomationPage);
