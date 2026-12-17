"use client";

import { useCallback } from "react";
import useSWR, { useSWRConfig } from "swr";
import type { BeeperStatus } from "@/utils/beeper/types";
import { uncachedJsonReader } from "@/utils/workspace/read-json";

export const readMessages = uncachedJsonReader(
  "Could not load messages.",
  15_000,
);
export const conversationListUrl = "/api/user/messages/conversations";

export function useMessagingStatus({ enabled = true, poll = false } = {}) {
  return useSWR<BeeperStatus>(
    enabled ? "/api/user/messages/status" : null,
    readMessages,
    {
      refreshInterval: poll ? 15_000 : 0,
      refreshWhenHidden: true,
    },
  );
}

/** Refresh every mounted messaging query once after a connection or group change. */
export function useRefreshMessages() {
  const { mutate } = useSWRConfig();
  return useCallback(
    () =>
      mutate((key: unknown) => {
        const parts = Array.isArray(key) ? key : [key];
        return parts.some(
          (value) =>
            typeof value === "string" && value.includes("/user/messages/"),
        );
      }),
    [mutate],
  );
}
