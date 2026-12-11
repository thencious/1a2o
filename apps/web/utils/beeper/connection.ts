import { localWorkspaceRoot } from "@/utils/local-workspace";
import "server-only";
import BeeperDesktop from "@beeper/desktop-api";
import { syncRooms } from "@/utils/native-messages/sync";
import { isDirectRoom, mixedChatPage } from "./mixed-inbox";
import { nativeClient } from "@/utils/native-messages/client";
import {
  nativePreferences,
  saveNativePreferences,
} from "@/utils/native-messages/host";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { env } from "@/env";
import { SafeError } from "@/utils/error";
import { encryptToken, decryptToken } from "@/utils/encryption";
export function assertBeeperOwner(userId: string) {
  if (
    env.LOCAL_BEEPER_ENABLED !== "true" ||
    env.LOCAL_BEEPER_OWNER_ID !== userId
  )
    throw new SafeError(
      "Messages is available only to the configured owner of this installation.",
    );
}
export function beeperDirectory() {
  const root = localWorkspaceRoot();
  return resolve(root, ".context/beeper");
}
type Connection = {
  owner: string;
  token: string;
  groups: string[];
  backend?: "native";
};
export async function beeperConnection(
  userId: string,
): Promise<Connection | null> {
  assertBeeperOwner(userId);
  try {
    const value = JSON.parse(
      await readFile(resolve(beeperDirectory(), "connection.json"), "utf8"),
    ) as Connection;
    if (value.owner !== userId || !value.token.startsWith("v1:"))
      throw new SafeError("Reconnect Beeper to this account.");
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
export async function saveBeeperConnection(value: Connection) {
  assertBeeperOwner(value.owner);
  if (value.backend === "native")
    return saveNativePreferences({
      owner: value.owner,
      backend: (await nativePreferences())?.backend ?? "native",
      groups: value.groups,
    });
  await mkdir(beeperDirectory(), { recursive: true });
  const temporary = resolve(
    beeperDirectory(),
    `connection-${randomUUID()}.tmp`,
  );
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
  await rename(temporary, resolve(beeperDirectory(), "connection.json"));
}
function client(token: string) {
  return new BeeperDesktop({
    accessToken: token,
    baseURL: "http://127.0.0.1:23373",
    timeout: 15_000,
    maxRetries: 0,
    logLevel: "off",
  });
}
export async function beeperSession(userId: string, chatId?: string) {
  assertBeeperOwner(userId);
  const preferences = await nativePreferences();
  if (
    preferences?.owner === userId &&
    (chatId ? isDirectRoom(chatId) : preferences.backend === "native")
  )
    return {
      client: nativeClient,
      settings: {
        owner: userId,
        token: "",
        groups: preferences.groups,
        backend: "native" as const,
      },
    };
  return legacySession(userId);
}
// Inbox reads can span connections. A room operation always gets the one
// concrete transport that owns its ID, including retries and scheduled sends.
export async function beeperInbox(userId: string) {
  assertBeeperOwner(userId);
  const prefs = await nativePreferences();
  if (prefs?.owner !== userId || prefs.backend !== "mixed")
    return beeperSession(userId);
  const legacy = await legacySession(userId).catch(() => null);
  let accountsPromise:
    | Promise<Awaited<ReturnType<typeof nativeClient.accounts.list>>>
    | undefined;
  const listAccounts = () =>
    (accountsPromise ??= (async () => {
      const [direct, previous] = await Promise.allSettled([
        nativeClient.accounts.list(),
        legacy ? legacy.client.accounts.list() : Promise.resolve([]),
      ]);
      const local = direct.status === "fulfilled" ? direct.value : [];
      if (!local.length && previous.status === "rejected")
        throw previous.reason;
      return [
        ...local,
        ...(previous.status === "fulfilled" ? previous.value : []),
      ];
    })());
  return {
    settings: {
      groups: [
        ...new Set([...prefs.groups, ...(legacy?.settings.groups ?? [])]),
      ],
    },
    client: {
      accounts: {
        list: listAccounts,
        contacts: {
          list: async (
            id: string,
            opts: { limit: number; direction: "before"; cursor?: string },
          ) => {
            if (
              (await listAccounts()).some(
                (a) =>
                  a.accountID === id &&
                  a.accountID === a.bridge.id + "/" + a.loginID,
              )
            )
              return nativeClient.accounts.contacts.list(id);
            if (!legacy)
              throw new SafeError("The Beeper connection is unavailable.");
            return legacy.client.accounts.contacts.list(id, opts);
          },
        },
      },
      chats: {
        list: async (opts: {
          limit: number;
          direction: "before";
          cursor?: string;
        }) =>
          mixedChatPage(
            opts.cursor,
            opts.limit,
            syncRooms,
            async (cursor) => {
              if (!legacy)
                throw new SafeError("The Beeper connection is unavailable.");
              return legacy.client.chats.list({ ...opts, cursor });
            },
            await listAccounts(),
          ),
      },
    },
  };
}
export async function legacySession(userId: string) {
  const value = await beeperConnection(userId);
  const token = value && decryptToken(value.token);
  if (!value || !token)
    throw new SafeError(
      "Connect Beeper Desktop under Messages settings first.",
    );
  return { client: client(token), settings: value };
}
export async function connectBeeper(userId: string, token: string) {
  assertBeeperOwner(userId);
  try {
    await client(token).accounts.list();
  } catch {
    throw new SafeError(
      "Could not connect. Keep Beeper running, enable its Desktop API, and check the access token.",
    );
  }
  const encrypted = encryptToken(token);
  if (!encrypted)
    throw new SafeError("Application encryption is not configured.");
  const previous = await beeperConnection(userId);
  // The first Beeper link joins an existing direct inbox. Renewing a token
  // preserves the user's chosen view.
  if (!previous) {
    const prefs = await nativePreferences();
    if (prefs?.owner === userId && prefs.backend === "native")
      await saveNativePreferences({ ...prefs, backend: "mixed" });
  }
  await saveBeeperConnection({
    owner: userId,
    token: encrypted,
    groups: previous?.groups ?? [],
  });
  return { connected: true };
}
