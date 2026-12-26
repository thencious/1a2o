"use client";

import { ScrollPreload } from "@inboxzero/mail-ui/ScrollPreload";
import useSWRInfinite from "swr/infinite";
import { pagePreload } from "@/utils/workspace/page-preload";
import { useMemo } from "react";
import { SparklesIcon, StopCircleIcon } from "lucide-react";
import { ClientOnly } from "@/components/ClientOnly";
import { SendersTable } from "@/components/GroupedTable";
import { LoadingContent } from "@/components/LoadingContent";
import { Button } from "@/components/ui/button";
import type { UncategorizedSendersResponse } from "@/app/api/user/categorize/senders/uncategorized/route";
import { TopBar } from "@/components/TopBar";
import { toastError } from "@/components/Toast";
import {
  useHasProcessingItems,
  pushToAiCategorizeSenderQueueAtom,
  stopAiCategorizeSenderQueue,
} from "@/store/ai-categorize-sender-queue";
import { SectionDescription } from "@/components/Typography";
import { PremiumTooltip } from "@/components/PremiumAlert";
import { usePremium } from "@/hooks/usePremium";
import { usePremiumModal } from "@/app/(app)/premium/PremiumModal";
import { Toggle } from "@/components/Toggle";
import { setAutoCategorizeAction } from "@/utils/actions/categorize";
import { TooltipExplanation } from "@/components/TooltipExplanation";
import type { CategoryWithRules } from "@/utils/category.server";
import { useAccount } from "@/providers/EmailAccountProvider";

export function Uncategorized({
  categories,
  autoCategorizeSenders,
}: {
  categories: CategoryWithRules[];
  autoCategorizeSenders: boolean;
}) {
  const { hasAiAccess } = usePremium();
  const { PremiumModal, openModal: openPremiumModal } = usePremiumModal();

  const { data: senderAddresses, preload, isLoading } = useSenders();
  const hasProcessingItems = useHasProcessingItems();

  const senders = useMemo(
    () =>
      senderAddresses?.map((sender) => ({
        address: sender.email,
        name: sender.name,
        category: null,
      })),
    [senderAddresses],
  );

  const { emailAccountId } = useAccount();

  return (
    <LoadingContent loading={!senderAddresses && isLoading}>
      <TopBar>
        <div className="flex gap-2">
          <PremiumTooltip
            showTooltip={!hasAiAccess}
            openModal={openPremiumModal}
          >
            <Button
              loading={hasProcessingItems}
              disabled={!hasAiAccess}
              onClick={async () => {
                if (!senderAddresses?.length) {
                  toastError({ description: "No senders to categorize" });
                  return;
                }

                pushToAiCategorizeSenderQueueAtom({
                  pushIds: senderAddresses.map((s) => s.email),
                  emailAccountId,
                });
              }}
            >
              <SparklesIcon className="mr-2 size-4" />
              Categorize all with AI
            </Button>
          </PremiumTooltip>

          {hasProcessingItems && (
            <Button
              variant="outline"
              onClick={() => {
                stopAiCategorizeSenderQueue();
              }}
            >
              <StopCircleIcon className="mr-2 size-4" />
              Stop
            </Button>
          )}
        </div>

        <div className="flex items-center">
          <div className="mr-1.5">
            <TooltipExplanation
              size="sm"
              text="Automatically categorize new senders when they email you"
            />
          </div>
          <AutoCategorizeToggle
            autoCategorizeSenders={autoCategorizeSenders}
            emailAccountId={emailAccountId}
          />
        </div>
      </TopBar>
      <ClientOnly>
        {senders?.length ? (
          <SendersTable senders={senders} categories={categories} />
        ) : (
          !isLoading &&
          !preload.next && (
            <SectionDescription className="p-4">
              No senders left to categorize!
            </SectionDescription>
          )
        )}
        <ScrollPreload {...preload} />
      </ClientOnly>
      <PremiumModal />
    </LoadingContent>
  );
}

function AutoCategorizeToggle({
  autoCategorizeSenders,
  emailAccountId,
}: {
  autoCategorizeSenders: boolean;
  emailAccountId: string;
}) {
  return (
    <Toggle
      name="autoCategorizeSenders"
      label="Auto categorize"
      enabled={autoCategorizeSenders}
      onChange={async (enabled) => {
        await setAutoCategorizeAction(emailAccountId, {
          autoCategorizeSenders: enabled,
        });
      }}
    />
  );
}

function useSenders() {
  const getKey = (
    pageIndex: number,
    previousPageData: UncategorizedSendersResponse | null,
  ) => {
    // Reached the end
    if (previousPageData && !previousPageData.nextOffset) return null;

    const baseUrl = "/api/user/categorize/senders/uncategorized";
    const offset = pageIndex === 0 ? 0 : previousPageData?.nextOffset;

    return `${baseUrl}?offset=${offset}`;
  };

  const { data, setSize, isLoading, isValidating } =
    useSWRInfinite<UncategorizedSendersResponse>(getKey, {
      revalidateOnFocus: false,
      revalidateFirstPage: false,
      persistSize: true,
      revalidateOnMount: true,
    });

  // Combine all senders from all pages
  const allSenders = useMemo(
    () => data?.flatMap((page) => page.uncategorizedSenders),
    [data],
  );

  return {
    data: allSenders,
    isLoading,
    preload: pagePreload(
      data,
      isValidating,
      setSize,
      (page) => page.nextOffset,
    ),
  };
}
