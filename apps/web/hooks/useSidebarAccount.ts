"use client";

import { useSearchParams } from "next/navigation";
import { useAccount } from "@/providers/EmailAccountProvider";

// Navigation and portalled menus follow the same account scope.
export function useSidebarAccount() {
  const { emailAccountId } = useAccount();
  const searchParams = useSearchParams();
  const isAllAccounts = searchParams.get("accountScope") !== "single";
  return { emailAccountId, searchParams, isAllAccounts };
}
