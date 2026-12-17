import useSWR from "swr";
import { useAccount } from "@/providers/EmailAccountProvider";
import type { GetBookingLinksResponse } from "@/app/api/user/booking-links/route";

export function useBookingLinks() {
  const { emailAccountId } = useAccount();
  return useSWR<GetBookingLinksResponse>(
    emailAccountId ? ["/api/user/booking-links", emailAccountId] : null,
  );
}
