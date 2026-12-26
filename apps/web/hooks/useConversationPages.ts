"use client";

import { useEffect, useEffectEvent, useMemo, useRef } from "react";
import useSWRInfinite from "swr/infinite";
import { conversationListUrl, readMessages } from "@/hooks/useMessagingStatus";
import { uniqueConversations } from "@/utils/beeper/conversations";
import type { ConversationPage } from "@/utils/beeper/types";
import { pagePreload } from "@/utils/workspace/page-preload";

export function useConversationPages({ enabled = true, live = false } = {}) {
  const { data, error, mutate, setSize, isValidating, isLoading } =
    useSWRInfinite<ConversationPage>(
      (index, previous) => {
        if (!enabled) return null;
        if (!index) return conversationListUrl;
        if (!previous?.hasMore || !previous.cursor) return null;
        return `${conversationListUrl}?cursor=${encodeURIComponent(previous.cursor)}`;
      },
      readMessages,
      {
        // A temporary transport outage pauses polling. Keep this session's
        // already loaded pages mounted until the connection comes back.
        keepPreviousData: true,
        revalidateFirstPage: false,
        revalidateOnFocus: false,
      },
    );
  // Loading history should not wait on a second request for the newest
  // conversations. Poll only the live head and any newly uncovered cursors.
  const refreshRecent = useEffectEvent((reconnected = false) => {
    if (reconnected ? !data : isValidating) return;
    mutate((current) => current, {
      revalidate: (page, url) => !page || url === conversationListUrl,
    });
  });
  const paused = useRef(false);
  useEffect(() => {
    if (!enabled) {
      paused.current = true;
      return;
    }
    // Re-enabling an infinite query can reuse its entire cached first page.
    // Fetch the head immediately on reconnect, without reloading older pages.
    if (paused.current) refreshRecent(true);
    paused.current = false;
    if (!live) return;
    const refresh = () => refreshRecent();
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [enabled, live]);

  const conversations = useMemo(
    () => uniqueConversations((data ?? []).map((page) => page.items)),
    [data],
  );
  return {
    data,
    error,
    mutate,
    isLoading,
    conversations,
    preload: pagePreload(
      data,
      isValidating,
      setSize,
      (page) => page.hasMore && page.cursor,
    ),
  };
}
