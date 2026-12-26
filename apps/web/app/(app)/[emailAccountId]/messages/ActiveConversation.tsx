"use client";

import type { ReactNode } from "react";
import type { useConversationInbox } from "@/hooks/useConversationInbox";
import { conversationHistoryScope } from "@/utils/messages/conversation-groups";
import type { RoomPresence } from "@/utils/messages/presence";
import { ConversationThread } from "./ConversationThread";
import { ForwardMessageDialog } from "./ForwardMessageDialog";

export function ActiveConversation({
  inbox,
  statuses,
  compactHeader,
}: {
  inbox: ReturnType<typeof useConversationInbox>;
  statuses?: RoomPresence;
  compactHeader?: ReactNode;
}) {
  const {
    active,
    all,
    mutate,
    preload,
    setSelected,
    forwarding,
    setForwarding,
  } = inbox;
  if (!active) return null;
  return (
    <>
      <ConversationThread
        key={conversationHistoryScope(active)}
        conversation={active}
        statuses={statuses}
        compactHeader={compactHeader}
        onBack={() => setSelected(null)}
        onSent={() => mutate()}
        onForward={setForwarding}
      />
      {forwarding && (
        <ForwardMessageDialog
          message={forwarding}
          conversations={all}
          preload={preload}
          onClose={() => setForwarding(null)}
          onSubmitted={() => mutate()}
          onForwarded={(conversation) => {
            setForwarding(null);
            setSelected(conversation);
          }}
        />
      )}
    </>
  );
}
