"use client";
import dynamic from "next/dynamic";
import useSWR from "swr";
import { workflowsUrl } from "@/hooks/useWorkflows";
import { useCallback, useEffect, useState } from "react";
import {
  type ReviewRequest,
  reviewEvent,
} from "@/utils/automation/prompt-review";

const Review = dynamic(
  () => import("./RulePromptReview").then((m) => m.RulePromptReview),
  { ssr: false },
);

// Remember only the opaque review IDs the user explicitly deferred. The
// encrypted rule book owns the unresolved warnings, including after restart.
const deferredKey = "1a2o.deferred-rule-prompts";
function deferredReviews(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(deferredKey) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function PromptReviewHost() {
  const [requests, setRequests] = useState<ReviewRequest[]>([]);
  const { data } = useSWR<ReviewRequest[]>(
    `${workflowsUrl}?view=reviews`,
    async (url) => {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load pending reviews.");
      return response.json();
    },
    { revalidateOnFocus: false },
  );
  const add = useCallback((request: ReviewRequest) => {
    setRequests((all) => {
      if (!request.open && all.some((r) => r.token === request.token))
        return all;
      const rest = all.filter((r) => r.token !== request.token);
      return request.open ? [request, ...rest] : [...rest, request];
    });
  }, []);
  useEffect(() => {
    for (const request of data ?? []) add(request);
  }, [data, add]);
  useEffect(() => {
    const onReview = (e: Event) =>
      add((e as CustomEvent<ReviewRequest>).detail);
    window.addEventListener(reviewEvent, onReview);
    return () => window.removeEventListener(reviewEvent, onReview);
  }, [add]);
  const dismiss = useCallback((token: string) => {
    setRequests((all) => all.filter((r) => r.token !== token));
  }, []);
  const ready = useCallback((token: string) => {
    const open = !deferredReviews().includes(token);
    setRequests((all) =>
      all.map((r) =>
        r.token === token && r.open === undefined ? { ...r, open } : r,
      ),
    );
  }, []);
  const later = useCallback((token: string) => {
    try {
      const ids = deferredReviews().filter((id) => id !== token);
      localStorage.setItem(
        deferredKey,
        JSON.stringify([...ids, token].slice(-250)),
      );
    } catch {
      // Without device storage the warning still persists in the rule book.
    }
    setRequests((all) =>
      all.map((r) => (r.token === token ? { ...r, open: false } : r)),
    );
  }, []);
  const next = requests.find((r) => r.open);
  return (
    <>
      {requests.map((request) => (
        <Review
          key={request.token}
          request={request}
          active={next === request}
          dismiss={dismiss}
          later={later}
          ready={ready}
        />
      ))}
    </>
  );
}
