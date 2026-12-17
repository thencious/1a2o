import "server-only";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { decryptToken, encryptToken } from "@/utils/encryption";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { atomicWrite, readText } from "./files.mjs";

/** Directory and suffix are constants owned by the feature. The key may
 * contain arbitrary user input and never becomes part of a filename. */
export function userDataFile(directory: string, key: string, suffix = "") {
  const digest = createHash("sha256").update(key).digest("hex");
  return resolve(
    localWorkspaceRoot(),
    ".context",
    directory,
    `${digest + suffix}.json`,
  );
}

/** Only a missing file is empty. An unreadable snapshot must never be
 * mistaken for an empty one during a read-modify-write. */
export async function readEncryptedJson<T = unknown>(
  path: string,
  { allowLegacy = false } = {},
): Promise<T | undefined> {
  let raw: string;
  try {
    raw = await readText(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (!allowLegacy && !raw.startsWith("v1:"))
    throw new Error("Expected an encrypted workspace file.");
  const plain = decryptToken(raw);
  if (!plain) throw new Error("Workspace data could not be decrypted.");
  const parsed: unknown = JSON.parse(plain);
  if (!parsed || typeof parsed !== "object")
    throw new Error("Invalid workspace snapshot.");
  return parsed as T;
}

export async function writeEncryptedJson(path: string, value: object) {
  const encoded = encryptToken(JSON.stringify(value));
  if (!encoded) throw new Error("Workspace encryption is unavailable.");
  await atomicWrite(path, encoded);
}
