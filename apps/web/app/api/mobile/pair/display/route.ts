import { phoneOwnerKey } from "@/utils/agents/phone/owner";
import { SafeError } from "@/utils/error";
import { withAuth } from "@/utils/middleware";
import { checkRateLimit, createRateLimitKey } from "@/utils/rate-limit";

export const POST = withAuth("mobile/pair/display", async (request) => {
  const key = await phoneOwnerKey(request, request.auth.userId, "scanner");
  const limit = await checkRateLimit({
    rule: {
      key: createRateLimitKey(["phone-agents-display", request.auth.userId]),
      limit: 6,
      windowSeconds: 60,
    },
    logger: request.logger,
  });
  if (limit.limited)
    throw new SafeError("Wait a minute before trying again.", 429);
  const response = await fetch("http://127.0.0.1:3014/display", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(3000),
  }).catch(() => null);
  if (response?.status !== 202)
    throw new SafeError("Use Pair phone in Agents settings on your PC.", 503);
  return new Response(null, {
    status: 202,
    headers: { "Cache-Control": "private, no-store" },
  });
});
