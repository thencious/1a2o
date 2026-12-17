"use client";

import dynamic from "next/dynamic";
import { useCallback } from "react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { useDisplayedEmail } from "@/hooks/useDisplayedEmail";
import { useAccount } from "@/providers/EmailAccountProvider";
import { isGoogleProvider } from "@/utils/email/provider-types";

const ThreadContent = dynamic(() =>
  import("@/components/ThreadContent").then((module) => module.ThreadContent),
);

export function EmailViewer() {
  const { provider } = useAccount();

  const {
    threadId,
    showEmail,
    showReplyButton,
    autoOpenForwardForMessageId,
    autoOpenReplyForMessageId,
  } = useDisplayedEmail();

  const hideEmail = useCallback(() => showEmail(null), [showEmail]);
  const supportsViewerReplies = isGoogleProvider(provider);

  return (
    <Sheet open={!!threadId} onOpenChange={hideEmail}>
      <SheetContent
        side="right"
        size="5xl"
        className="overflow-y-auto bg-background p-6"
        overlay="transparent"
      >
        {threadId && (
          <ThreadContent
            threadId={threadId}
            showReplyButton={supportsViewerReplies && showReplyButton}
            autoOpenReplyForMessageId={
              supportsViewerReplies
                ? (autoOpenReplyForMessageId ?? undefined)
                : undefined
            }
            autoOpenForwardForMessageId={
              supportsViewerReplies
                ? (autoOpenForwardForMessageId ?? undefined)
                : undefined
            }
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
