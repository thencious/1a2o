import useSWR from "swr";
import type { GetEmailAccountsResponse } from "@/app/api/user/email-accounts/route";
import { swrFetcher } from "@/providers/swr-fetcher";

export const EMAIL_ACCOUNTS_KEY = "/api/user/email-accounts";

export function useAccounts(enabled = true, watchConnection = false) {
  return useSWR<GetEmailAccountsResponse>(
    enabled ? EMAIL_ACCOUNTS_KEY : null,
    swrFetcher,
    {
      revalidateOnFocus: watchConnection,
      refreshInterval: watchConnection ? 20_000 : 0,
    },
  );
}
