import useSWR from "swr";
import { useAccount } from "@/providers/EmailAccountProvider";
import type { GetAvailabilityResponse } from "@/app/api/user/availability/route";

export function useDefaultAvailability() {
  const { emailAccountId } = useAccount();
  return useSWR<GetAvailabilityResponse>(
    emailAccountId ? ["/api/user/availability", emailAccountId] : null,
  );
}
