"use client";
import useSWR from "swr";
import type { AttentionTab } from "@/utils/attention/types";
// The runtime owns the single poller. Other consumers only subscribe to SWR.
export function useAttention({ poll = false } = {}) {
  return useSWR<{
    enabled: boolean;
    counts: Partial<Record<AttentionTab, number>>;
    through: number;
    inboundWarnings?: { id: string; since: number; message: string }[];
    activation?: { id: string; path: string; createdAt: number } | null;
  }>(
    "/api/user/attention",
    async (url) => {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load attention status");
      return response.json();
    },
    { refreshInterval: poll ? 3000 : 0, revalidateOnFocus: false },
  );
}
