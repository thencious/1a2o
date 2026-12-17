import { monitoring } from "@/utils/monitoring";
import { env } from "@/env";
import type { Logger } from "@/utils/logger";

import { auth } from "@/utils/auth";
import { trackError } from "@/utils/posthog";

export async function logErrorToPosthog(
  type: "api" | "action",
  url: string,
  errorType: string,
  emailAccountId: string,
  logger: Logger,
) {
  if (!monitoring && !env.NEXT_PUBLIC_POSTHOG_KEY) return;
  try {
    const session = await auth();
    if (session?.user.email) {
      monitoring?.setUser({ email: session.user.email });
      if (!env.NEXT_PUBLIC_POSTHOG_KEY) return;
      await trackError({
        email: session.user.email,
        emailAccountId,
        errorType,
        type,
        url,
      });
    }
  } catch (error) {
    logger.error("Error logging to PostHog:", { error });
  }
}
