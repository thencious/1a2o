import "server-only";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { SafeError } from "@/utils/error";

export const matrixOwner = "@owner:messaging.localhost";
export const matrixOrigin = "http://127.0.0.1:29400";
export const nativeDir = () =>
  resolve(
    /* turbopackIgnore: true */ localWorkspaceRoot(),
    ".context/native-messages",
  );

export interface Network {
  name: string;
  port?: number;
  reason?: string;
}
export async function networks(): Promise<Record<string, Network>> {
  return JSON.parse(
    await readFile(
      resolve(
        /* turbopackIgnore: true */ localWorkspaceRoot(),
        "scripts/native-messages/networks.json",
      ),
      "utf8",
    ),
  );
}
export async function readOptional<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(
      await readFile(
        resolve(/* turbopackIgnore: true */ nativeDir(), file),
        "utf8",
      ),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
type Preferences = {
  owner: string;
  backend: "native" | "desktop" | "mixed";
  groups: string[];
};
export const nativePreferences = () =>
  readOptional<Preferences>("preferences.json");
export async function saveNativePreferences(value: Preferences) {
  await writePrivate("preferences.json", value);
}
export async function writePrivate(file: string, value: unknown) {
  await mkdir(nativeDir(), { recursive: true, mode: 0o700 });
  const temp = resolve(
    /* turbopackIgnore: true */ nativeDir(),
    randomUUID() + ".tmp",
  );
  await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
  await rename(temp, resolve(/* turbopackIgnore: true */ nativeDir(), file));
}
export async function matrixToken() {
  const session = await readOptional<{ token: string; owner: string }>(
    "session.json",
  );
  if (session?.owner !== matrixOwner || !session.token)
    throw new SafeError("The messaging service is starting.");
  return session.token;
}
export async function matrixFetch(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + (await matrixToken()));
  const res = await fetch(matrixOrigin + path, {
    ...options,
    headers,
    cache: "no-store",
    redirect: "error",
    signal: options.signal ?? AbortSignal.timeout(20000),
  });
  if (!res.ok)
    throw new SafeError(
      "The local messaging service returned HTTP " + res.status + ".",
    );
  return res;
}
export async function matrixJSON(path: string, method = "GET", data?: unknown) {
  return (
    await matrixFetch("/_matrix/client/v3" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
    })
  ).json();
}
export async function provision(
  key: string,
  path: string,
  body?: Record<string, string | string[]>,
  loginId?: string,
  timeout = 100000,
) {
  const net = (await networks())[key];
  if (!net?.port)
    throw new SafeError(net?.reason ?? "Unknown messaging network.");
  const host = await readOptional<{
    bridges: Record<string, { provision: string }>;
  }>("host.json");
  if (!host?.bridges[key])
    throw new SafeError("The messaging service is starting.");
  const url = new URL(
    "http://127.0.0.1:" + net.port + "/_matrix/provision/v3/" + path,
  );
  url.searchParams.set("user_id", matrixOwner);
  if (loginId) url.searchParams.set("login_id", loginId);
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      Authorization: "Bearer " + host.bridges[key].provision,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
  const value = await response.json();
  if (!response.ok)
    throw new SafeError(
      typeof value.error === "string"
        ? value.error.slice(0, 360)
        : "The network could not complete this step.",
    );
  return value;
}
const launches = new Map<string, number>();
export function startHelper(
  script: "runtime" | "install" | "signin",
  ...args: string[]
) {
  const key = [script, ...args].join("/");
  if (script !== "signin" && Date.now() - (launches.get(key) ?? 0) < 10000)
    return;
  launches.set(key, Date.now());
  const child = spawn(
    /* turbopackIgnore: true */ process.env.LOCAL_AGENTS_PYTHON ||
      (process.platform === "win32" ? "python" : "python3"),
    [
      resolve(
        /* turbopackIgnore: true */ localWorkspaceRoot(),
        "scripts/native-messages/" + script + ".py",
      ),
      ...args,
    ],
    {
      cwd: localWorkspaceRoot(),
      windowsHide: true,
      detached: true,
      stdio: "ignore",
    },
  );
  child.on("error", () => launches.delete(key));
  child.unref();
}
