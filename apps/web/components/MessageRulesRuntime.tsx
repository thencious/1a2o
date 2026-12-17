"use client";

import { usePathname } from "next/navigation";
import useSWR from "swr";
import {
  conversationListUrl,
  readMessages,
  useMessagingStatus,
} from "@/hooks/useMessagingStatus";

export function MessageRulesRuntime() {
  const pathname = usePathname();
  const { data: status } = useMessagingStatus({ poll: true });

  // The first page also queues classifications. Reuse it when switching to
  // Messages, where the visible list takes over with a faster refresh rate.
  useSWR(
    status?.running && !pathname.endsWith("/messages")
      ? conversationListUrl
      : null,
    readMessages,
    {
      refreshInterval: 15_000,
      refreshWhenHidden: true,
      revalidateOnFocus: false,
    },
  );
  return null;
}
