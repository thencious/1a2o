import { monitoring } from "@/utils/monitoring";
import { beforeSend, beforeSendTransaction } from "@/utils/sentry-scrub";

export function register() {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  monitoring?.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    tracesSampleRate: 0.1,
    beforeSend,
    beforeSendTransaction,
  });
}

export const onRequestError = monitoring?.captureRequestError;
