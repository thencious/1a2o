import { env } from "@/env";
import { auth } from "@/utils/auth";
import { SafeError } from "@/utils/error";
import prisma from "@/utils/prisma";

export async function pairedSession(request: Request, userId: string) {
  const session = await auth(request.headers);
  const sessionId = session?.session?.id;
  if (!sessionId || session.user.id !== userId)
    throw new SafeError("Sign in first.", 403);
  return prisma.verificationToken.findFirst({
    where: {
      identifier: {
        startsWith: `android-device:${userId}:`,
        contains: JSON.stringify({ sessionId }).slice(1, -1),
      },
    },
    select: { expires: true },
  });
}

// An active workspace pairing is required in addition to normal app auth.
// Installing an update must never grant access to the PC's control key.
export async function requirePairedOwner(request: Request, userId: string) {
  const owner = env.LOCAL_AGENTS_OWNER_ID || env.LOCAL_BEEPER_OWNER_ID;
  const site = request.headers.get("sec-fetch-site");
  if (
    !owner ||
    userId !== owner ||
    (site && !["same-origin", "none"].includes(site))
  ) {
    throw new SafeError("Use the paired phone to update.", 403);
  }
  const session = await pairedSession(request, userId);
  if (!session || session.expires <= new Date()) {
    throw new SafeError("Use the paired phone to update.", 403);
  }
}
