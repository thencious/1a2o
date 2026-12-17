"use client";

import { useEffect } from "react";
import { monitoring } from "@/utils/monitoring";
import { useAccount } from "@/providers/EmailAccountProvider";

export function SentryIdentify({ email }: { email: string }) {
  const { emailAccountId } = useAccount();

  useEffect(() => {
    monitoring?.setUser({ email });
  }, [email]);

  useEffect(() => {
    if (emailAccountId) {
      monitoring?.setTag("emailAccountId", emailAccountId);
    } else {
      monitoring?.setTag("emailAccountId", undefined);
    }
  }, [emailAccountId]);

  return null;
}
