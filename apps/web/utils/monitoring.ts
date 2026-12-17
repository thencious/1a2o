import * as Sentry from "@sentry/nextjs";

// The build sets an empty DSN for installations without an error collector.
// Keep this branch static so those builds can drop the browser SDK and replay.
export const monitoring =
  process.env.NEXT_PUBLIC_SENTRY_DSN === "" ? undefined : Sentry;

export function identifyMonitoredAccount({
  id,
  userId,
  email,
}: {
  id: string;
  userId: string;
  email: string;
}) {
  monitoring?.setTag("emailAccountId", id);
  monitoring?.setUser({ id: userId, email });
}
