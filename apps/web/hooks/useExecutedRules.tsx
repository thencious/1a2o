import { useNumberedPages } from "@/hooks/useNumberedPages";
import type { GetExecutedRulesResponse } from "@/app/api/user/executed-rules/history/route";

export function useExecutedRules({
  ruleId,
  threadId,
  excludeMessageId,
}: {
  ruleId: string;
  threadId?: string;
  excludeMessageId?: string;
}) {
  return useNumberedPages<GetExecutedRulesResponse>((page) => {
    const params = new URLSearchParams({ page: String(page), ruleId });
    if (threadId) params.set("threadId", threadId);
    if (excludeMessageId) params.set("excludeMessageId", excludeMessageId);
    return `/api/user/executed-rules/history?${params}`;
  });
}
