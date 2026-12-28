import { createHmac } from "node:crypto";
import { env } from "@/env";
import { pairedSession } from "@/utils/mobile-pairing/paired-session";
import { SafeError } from "@/utils/error";

// For Agents, workspace sessions may only ring the pairing window. Reading the invitation
// or managing phones requires a local, non-Android session on the owner's PC.
export async function phoneOwnerKey(
  request: Request,
  userId: string,
  mode: "desktop" | "scanner",
) {
  const host = request.headers.get("host");
  const denied = () =>
    new SafeError("Open Agents settings on your computer.", 403);
  if (
    env.LOCAL_AGENTS_ENABLED !== "true" ||
    userId !== env.LOCAL_AGENTS_OWNER_ID ||
    !env.INTERNAL_API_KEY
  )
    throw denied();
  if (mode === "desktop") {
    if (
      !["localhost:3000", "127.0.0.1:3000"].includes(host ?? "") ||
      (request.method !== "GET" &&
        request.headers.get("origin") !== `http://${host}`)
    )
      throw denied();
  } else if (
    request.method !== "POST" ||
    request.headers.has("origin") ||
    request.headers.get("x-1a2o-scanner") !== "agents"
  )
    throw denied();

  const phoneSession = await pairedSession(request, userId);
  if (
    mode === "desktop"
      ? !!phoneSession
      : !phoneSession || phoneSession.expires <= new Date()
  )
    throw denied();
  return createHmac("sha256", env.INTERNAL_API_KEY)
    .update("1a2o/phone-control/v1")
    .digest("hex");
}
