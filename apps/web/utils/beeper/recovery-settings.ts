import "server-only";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runInSequence } from "@/utils/storage/files.mjs";
import { writeEncryptedJson } from "@/utils/storage/encrypted-json";
import { decryptToken } from "@/utils/encryption";
import { SafeError } from "@/utils/error";
import { assertBeeperOwner, beeperDirectory } from "./connection";

export type BeeperRecoverySettings = {
  autoStart: boolean;
  autoVerify: boolean;
  recoveryKey: string;
  accountId: string | null;
  blockedFingerprint: string | null;
};
function recoveryFile() {
  return resolve(beeperDirectory(), "recovery.json");
}
export async function getBeeperRecoverySettings(
  userId: string,
): Promise<BeeperRecoverySettings> {
  assertBeeperOwner(userId);
  try {
    const plain = decryptToken(await readFile(recoveryFile(), "utf8"));
    if (!plain) throw new Error("Recovery settings cannot be decrypted");
    const value = JSON.parse(plain);
    if (value.owner !== userId)
      throw new Error("Recovery settings belong to another owner");
    return {
      autoStart: value.autoStart !== false,
      autoVerify: value.autoVerify !== false,
      recoveryKey:
        typeof value.recoveryKey === "string" ? value.recoveryKey : "",
      accountId: typeof value.accountId === "string" ? value.accountId : null,
      blockedFingerprint:
        typeof value.blockedFingerprint === "string"
          ? value.blockedFingerprint
          : null,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      throw new SafeError(
        "Beeper recovery settings could not be read securely.",
      );
    return {
      autoStart: true,
      autoVerify: true,
      recoveryKey: "",
      accountId: null,
      blockedFingerprint: null,
    };
  }
}
export async function updateBeeperRecoverySettings<T>(
  userId: string,
  change: (
    settings: BeeperRecoverySettings,
    checkpoint: () => Promise<void>,
  ) => Promise<T>,
) {
  assertBeeperOwner(userId);
  const file = recoveryFile();
  return runInSequence(file, async () => {
    const settings = await getBeeperRecoverySettings(userId);
    let persisted = JSON.stringify(settings);
    const checkpoint = async () => {
      const serialized = JSON.stringify(settings);
      if (serialized === persisted) return;
      await writeEncryptedJson(file, { owner: userId, ...settings });
      persisted = serialized;
    };
    const result = await change(settings, checkpoint);
    await checkpoint();
    return result;
  });
}
