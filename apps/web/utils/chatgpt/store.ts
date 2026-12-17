import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { runInSequence } from "@/utils/storage/files.mjs";
import { randomUUID } from "node:crypto";
import { rename, unlink } from "node:fs/promises";

export type ChatGPTAccount = {
  hostId: string;
  enabled: boolean;
  clientId?: string;
  subject?: string;
  email?: string;
  accessToken?: string;
  refreshToken?: string;
  idToken?: string;
  expiresAt?: number;
  scopes: string[];
  model?: string;
  reasoningEffort?: string;
  models?: {
    id: string;
    name: string;
    defaultReasoning?: string;
    reasoningLevels?: { effort: string; description: string }[];
  }[];
  catalogAt?: number;
  pendingLogin?: { state: string; expiresAt: number };
  loginError?: string;
};
export type ChatGPTAttempt = {
  userId: string;
  state: string;
  nonce: string;
  verifier: string;
  redirectUri: string;
  expiresAt: number;
  clientId?: string;
  subject?: string;
};
const file = (key: string) => userDataFile("chatgpt", key);
export async function readChatGPTAccount(userId: string) {
  return (
    (await readEncryptedJson<ChatGPTAccount>(file(`account:${userId}`))) ?? null
  );
}
export async function updateChatGPTAccount<T>(
  userId: string,
  update: (
    account: ChatGPTAccount,
  ) => Promise<{ account: ChatGPTAccount; result: T }>,
) {
  const target = file(`account:${userId}`);
  return runInSequence(target, async () => {
    const current = (await readChatGPTAccount(userId)) ?? {
      hostId: `urn:uuid:${randomUUID()}`,
      enabled: false,
      scopes: [],
    };
    const { account, result } = await update(current);
    await writeEncryptedJson(target, account);
    return result;
  });
}
export const saveChatGPTAttempt = (attempt: ChatGPTAttempt) =>
  writeEncryptedJson(file(`attempt:${attempt.state}`), attempt);
export async function consumeChatGPTAttempt(state: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(state))
    throw new Error("Invalid sign-in state.");
  const path = file(`attempt:${state}`),
    consumed = `${path}.${randomUUID()}.used`;
  await rename(path, consumed);
  try {
    const attempt = await readEncryptedJson<ChatGPTAttempt>(consumed);
    if (!attempt || attempt.state !== state || attempt.expiresAt < Date.now())
      throw new Error("Sign-in expired. Please try again.");
    return attempt;
  } finally {
    await unlink(consumed);
  }
}
