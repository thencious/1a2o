import { localWorkspaceRoot } from "@/utils/local-workspace";
import "server-only";
import { randomUUID } from "node:crypto";
import { openBrowserLink } from "@/utils/desktop-browser.mjs";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { env } from "@/env";
import { SafeError } from "@/utils/error";
import {
  acceptLinkedInBrowserSession,
  connectLinkedInContacts,
  syncLinkedInContacts,
} from "./contacts";
import { linkedInBrowserSession } from "./voyager";

type SignInJob = {
  phase: "opening" | "waiting" | "saving" | "connected" | "cancelled" | "error";
  error: string | null;
  startedAt: number;
  child?: ChildProcess;
  state?: string;
};
const shared = globalThis as typeof globalThis & {
  zenroLinkedInSignIns?: Map<string, SignInJob>;
};
const jobs: Map<string, SignInJob> = shared.zenroLinkedInSignIns ?? new Map();
shared.zenroLinkedInSignIns = jobs;

export function linkedInSignInStatus(userId: string) {
  const job = jobs.get(userId);
  if (
    job?.state &&
    job.phase === "waiting" &&
    Date.now() - job.startedAt >= 900_000
  ) {
    job.phase = "error";
    job.error =
      "LinkedIn authorization expired. Open a new authorization window.";
    delete job.state;
  }
  return job ? { phase: job.phase, error: job.error } : null;
}

export function cancelLinkedInSignIn(userId: string) {
  const job = jobs.get(userId);
  if (job && ["opening", "waiting"].includes(job.phase)) {
    job.phase = "cancelled";
    delete job.state;
    if (job.child?.connected) job.child.disconnect();
  }
}

export function startLinkedInSignIn(userId: string) {
  if (userId !== (env.LOCAL_BEEPER_OWNER_ID || env.LOCAL_AGENTS_OWNER_ID))
    throw new SafeError(
      "LinkedIn sign-in is available only to this desktop installation’s owner.",
    );
  const previous = jobs.get(userId);
  if (
    previous &&
    ["opening", "waiting", "saving"].includes(previous.phase) &&
    Date.now() - previous.startedAt < 900_000
  )
    return { started: true };
  if (env.LINKEDIN_CONTACTS_CLIENT_ID && env.LINKEDIN_CONTACTS_CLIENT_SECRET) {
    const state = randomUUID();
    const job: SignInJob = {
      phase: "waiting",
      error: null,
      startedAt: Date.now(),
      state,
    };
    jobs.set(userId, job);
    const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: env.LINKEDIN_CONTACTS_CLIENT_ID,
      redirect_uri: callbackUri,
      state,
      scope: "r_dma_portability_3rd_party",
    }).toString();
    return openBrowserLink(url.href)
      .then(() => ({ started: true }))
      .catch(() => {
        job.phase = "error";
        delete job.state;
        throw new SafeError("Could not open the selected browser.");
      });
  }
  const root = localWorkspaceRoot();
  const script = resolve(root, "scripts/local-openrouter/linkedin-sign-in.mjs");
  if (!existsSync(script))
    throw new SafeError(
      "This 1a2o server does not have the desktop LinkedIn sign-in helper installed.",
    );
  const child = spawn(process.execPath, [script], {
    cwd: root,
    windowsHide: true,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  const job: SignInJob = {
    phase: "opening",
    error: null,
    startedAt: Date.now(),
    child,
  };
  jobs.set(userId, job);
  child.on("message", async (message) => {
    if (
      jobs.get(userId) !== job ||
      !["opening", "waiting"].includes(job.phase) ||
      !message ||
      typeof message !== "object" ||
      !("type" in message)
    )
      return;
    if (message.type === "opened") job.phase = "waiting";
    if (message.type === "cancelled") job.phase = "cancelled";
    if (message.type === "error") {
      job.phase = "error";
      job.error =
        "LinkedIn sign-in could not finish. Try again and complete any verification.";
    }
    if (message.type === "session" && "session" in message) {
      job.phase = "saving";
      try {
        const parsed = linkedInBrowserSession.safeParse(message.session);
        if (!parsed.success) {
          job.phase = "error";
          job.error =
            "LinkedIn sign-in finished, but the browser returned an incomplete session.";
          return;
        }
        const session = parsed.data;
        await acceptLinkedInBrowserSession(userId, session);
        const status = await syncLinkedInContacts(userId, true);
        job.phase =
          status.error || status.requiresReconnect ? "error" : "connected";
        job.error = status.error ?? null;
      } catch {
        job.phase = "error";
        job.error =
          "The LinkedIn session could not be saved. Please reconnect.";
      }
    }
  });
  child.on("error", () => {
    job.phase = "error";
    job.error = "Could not open the LinkedIn sign-in window.";
  });
  child.on("exit", () => {
    if (["opening", "waiting"].includes(job.phase)) job.phase = "cancelled";
  });
  return { started: true };
}

const callbackUri = "http://localhost:3000/api/linkedin-contacts/callback";

export async function finishLinkedInAuthorization(url: URL) {
  const owner = env.LOCAL_BEEPER_OWNER_ID || env.LOCAL_AGENTS_OWNER_ID;
  const job = owner ? jobs.get(owner) : undefined;
  const state = url.searchParams.get("state");
  if (
    !owner ||
    !state ||
    !job ||
    job.state !== state ||
    job.phase !== "waiting" ||
    Date.now() - job.startedAt >= 900_000
  ) {
    return {
      ok: false,
      message:
        "This authorization expired. Return to Contacts and open a new one.",
    };
  }
  delete job.state;
  job.phase = "saving";
  try {
    const code = url.searchParams.get("code");
    if (!code)
      throw new SafeError("LinkedIn authorization was cancelled or denied.");
    const response = await fetch(
      "https://www.linkedin.com/oauth/v2/accessToken",
      {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: callbackUri,
          client_id: env.LINKEDIN_CONTACTS_CLIENT_ID!,
          client_secret: env.LINKEDIN_CONTACTS_CLIENT_SECRET!,
        }),
      },
    );
    const body = response.ok ? await response.json() : null;
    if (typeof body?.access_token !== "string")
      throw new SafeError("LinkedIn did not issue a contacts access token.");
    const status = await connectLinkedInContacts(owner, body.access_token);
    job.phase = "connected";
    return {
      ok: true,
      message:
        status.error ?? "LinkedIn contacts synced. You can return to 1a2o.",
    };
  } catch (error) {
    job.phase = "error";
    job.error =
      error instanceof SafeError
        ? error.message
        : "Could not finish LinkedIn contacts authorization.";
    return { ok: false, message: job.error };
  }
}
