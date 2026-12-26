import { createHmac } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/env";
import { auth } from "@/utils/auth";
import { SafeError } from "@/utils/error";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { withAuth } from "@/utils/middleware";
import prisma from "@/utils/prisma";

const headers = { "Cache-Control": "private, no-store" };

async function desktopOwner(request: Request, userId: string) {
  const host = request.headers.get("host");
  const denied = () =>
    new SafeError("Open Agents settings on your computer.", 403);
  if (
    env.LOCAL_AGENTS_ENABLED !== "true" ||
    userId !== env.LOCAL_AGENTS_OWNER_ID ||
    !env.INTERNAL_API_KEY ||
    !["localhost:3000", "127.0.0.1:3000"].includes(host ?? "") ||
    (request.method !== "GET" &&
      request.headers.get("origin") !== `http://${host}`)
  )
    throw denied();
  // Workspace pairing grants a mobile web session, never permission to pair
  // another device with Codex, including via a loopback USB connection.
  const session = await auth(request.headers);
  const sessionId = session?.session?.id;
  if (!sessionId || session.user.id !== userId) throw denied();
  const phoneSession = await prisma.verificationToken.findFirst({
    where: {
      identifier: {
        startsWith: `android-device:${userId}:`,
        contains: JSON.stringify({ sessionId }).slice(1, -1),
      },
    },
    select: { expires: true },
  });
  if (phoneSession) throw denied();
  return createHmac("sha256", env.INTERNAL_API_KEY)
    .update("1a2o/phone-control/v1")
    .digest("hex");
}

async function control(request: Request, userId: string) {
  const key = await desktopOwner(request, userId);
  if (
    !existsSync(
      /* turbopackIgnore: true */ resolve(
        /* turbopackIgnore: true */ localWorkspaceRoot(),
        ".context/phone-agents/config.enc",
      ),
    )
  ) {
    if (request.method === "GET")
      return NextResponse.json({ configured: false }, { headers });
    throw new SafeError("The Agents relay has not been configured.", 409);
  }
  const path =
    request.method === "GET"
      ? "/status"
      : request.method === "POST"
        ? "/invite"
        : "/devices/" +
          z.object({ id: z.string().uuid() }).parse(await request.json()).id;
  try {
    const response = await fetch(`http://127.0.0.1:3014${path}`, {
      method: request.method,
      headers: { Authorization: `Bearer ${key}` },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok)
      return NextResponse.json(await response.json(), { headers });
  } catch {
    // Keep internal errors and local service configuration on the computer.
  }
  throw new SafeError(
    "The phone connection service is unavailable. Reopen 1a2o and retry.",
    503,
  );
}

export const PUT = withAuth("agents/phone/setup", async (request) => {
  await desktopOwner(request, request.auth.userId);
  const invitation = z
    .object({
      url: z.string().max(256).startsWith("wss://"),
      tenant: z.string().regex(/^[a-zA-Z0-9_-]{43}$/),
      signature: z.string().regex(/^[a-f0-9]{64}$/),
      grant: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .parse(await request.json());
  const cwd = localWorkspaceRoot();
  // Use the same credential validation and encrypted storage as provisioning.
  // Never put an enrollment secret on the command line or in a URL.
  const success = await new Promise<boolean>((done) => {
    const child = execFile(
      process.execPath,
      ["scripts/phone-agents/setup.mjs", "import"],
      { cwd, windowsHide: true, timeout: 18_000 },
      (error) => done(!error),
    );
    child.stdin?.on("error", () => done(false));
    child.stdin?.end(JSON.stringify(invitation));
  });
  if (!success)
    throw new SafeError("Could not verify the relay invitation.", 400);
  const child = spawn(process.execPath, ["scripts/phone-agents/worker.mjs"], {
    cwd,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.on("error", () => {});
  child.unref();
  return NextResponse.json({ configured: true }, { headers });
});

export const GET = withAuth("agents/phone/status", (request) =>
  control(request, request.auth.userId),
);
export const POST = withAuth("agents/phone/invite", (request) =>
  control(request, request.auth.userId),
);
export const DELETE = withAuth("agents/phone/remove", (request) =>
  control(request, request.auth.userId),
);
