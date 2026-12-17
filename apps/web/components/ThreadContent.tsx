"use client";

import { EmailThread } from "@/components/email-list/EmailThread";
import { useThread } from "@/hooks/useThread";
import { LoadingContent } from "@/components/LoadingContent";
import { ErrorBoundary } from "@/components/ErrorBoundary";

export function ThreadContent({
  threadId,
  showReplyButton,
  autoOpenReplyForMessageId,
  autoOpenForwardForMessageId,
  topRightComponent,
  onSendSuccess,
}: {
  threadId: string;
  showReplyButton: boolean;
  autoOpenReplyForMessageId?: string;
  autoOpenForwardForMessageId?: string;
  topRightComponent?: React.ReactNode;
  onSendSuccess?: (messageId: string, threadId: string) => void;
}) {
  const { data, isLoading, error, mutate } = useThread({ id: threadId });

  return (
    <ErrorBoundary extra={{ component: "ThreadContent", threadId }}>
      <LoadingContent
        loading={isLoading && !data}
        error={data ? undefined : error}
      >
        {data && (
          <EmailThread
            key={data.thread.id}
            messages={data.thread.messages}
            refetch={mutate}
            showReplyButton={showReplyButton}
            autoOpenReplyForMessageId={autoOpenReplyForMessageId}
            autoOpenForwardForMessageId={autoOpenForwardForMessageId}
            topRightComponent={topRightComponent}
            onSendSuccess={onSendSuccess}
            withHeader
          />
        )}
      </LoadingContent>
    </ErrorBoundary>
  );
}
