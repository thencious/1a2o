import useSWR from "swr";
import { useAccount } from "@/providers/EmailAccountProvider";
import type { GetCalendarsResponse } from "@/app/api/user/calendars/route";

export function useCalendars() {
  const { emailAccountId } = useAccount();
  return useSWR<GetCalendarsResponse>(
    emailAccountId ? ["/api/user/calendars", emailAccountId] : null,
  );
}
