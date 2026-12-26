import { useMemo } from "react";
import { useNumberedPages } from "@/hooks/useNumberedPages";
import type { ColdEmailsResponse } from "@/app/api/user/cold-email/route";
import { ColdEmailStatus } from "@/generated/prisma/enums";

export function useColdEmails(rejected = false) {
  const status = rejected
    ? `&status=${ColdEmailStatus.USER_REJECTED_COLD}`
    : "";
  const { data, error, isLoading, mutate, preload } =
    useNumberedPages<ColdEmailsResponse>(
      (page) => `/api/user/cold-email?page=${page}${status}`,
    );
  const coldEmails = useMemo(
    () =>
      Array.from(
        new Map(
          data?.flatMap((page) =>
            page.coldEmails.map((row) => [row.id, row] as const),
          ),
        ).values(),
      ),
    [data],
  );
  return {
    coldEmails,
    error: data ? undefined : error,
    isLoading,
    mutate,
    preload,
  };
}
