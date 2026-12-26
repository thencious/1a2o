"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { useConversationPages } from "@/hooks/useConversationPages";
import { useMessageDrafts } from "@/hooks/useMessageDrafts";
import { readMessages } from "@/hooks/useMessagingStatus";
import { useRuleDrafts } from "@/hooks/useWorkflows";
import { readBeeperChatAction } from "@/utils/actions/beeper";
import { conversationsWithDrafts } from "@/utils/beeper/message-drafts";
import type { ChatMessage, Conversation } from "@/utils/beeper/types";
import {
  groupConversations,
  type ConversationGroup,
} from "@/utils/messages/conversation-groups";

export function useConversationInbox(enabled: boolean) {
  const pages = useConversationPages({ enabled, live: true });
  const { data: groups, mutate: refreshGroups } = useSWR<ConversationGroup[]>(
    "/api/user/messages/groups",
    readMessages,
  );
  const drafts = useMessageDrafts();
  const { data: suggestions } = useRuleDrafts();
  const grouped = useMemo(
    () => groupConversations(pages.conversations, groups ?? []),
    [pages.conversations, groups],
  );
  const all = useMemo(
    () => conversationsWithDrafts(grouped, drafts, suggestions),
    [grouped, drafts, suggestions],
  );
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  // The open thread stays available if a live page refresh moves it below
  // the loaded portion of the list, or out of an unread-only filter.
  const active =
    selected && (grouped.find((item) => item.id === selected.id) ?? selected);
  function open(item: Conversation) {
    setSelected(item);
    Promise.allSettled(
      (item.members ?? [item]).map((member) =>
        readBeeperChatAction({ chatId: member.id }),
      ),
    )
      .then((result) => {
        if (result.some((row) => row.status === "fulfilled" && row.value?.data))
          return pages.mutate();
      })
      .catch(() => {});
  }
  return {
    ...pages,
    all,
    refreshGroups,
    active,
    setSelected,
    open,
    forwarding,
    setForwarding,
  };
}
