import useSWR from "swr";
import type { GetErrorMessagesResponse } from "@/app/api/user/error-messages/route";
import { ACCOUNT_DISCONNECTED_ERROR_TYPE } from "@/utils/config";

export function useUserErrors(watch = false) {
  const result = useSWR<GetErrorMessagesResponse>("/api/user/error-messages", {
    refreshInterval: watch ? 15_000 : 0,
    revalidateOnFocus: true,
  });
  const mailboxWarning = result.data?.[ACCOUNT_DISCONNECTED_ERROR_TYPE];
  return {
    data: result.data,
    error: result.error,
    mutate: result.mutate,
    affectedMailboxes: mailboxWarning?.affectedMailboxes ?? [],
  };
}
