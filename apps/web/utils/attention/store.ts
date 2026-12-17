import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { runInSequence } from "@/utils/storage/files.mjs";
import { SafeError } from "@/utils/error";
import type { AttentionState } from "./types";

export function attentionOwner() {
  return process.env.LOCAL_BEEPER_OWNER_ID || process.env.LOCAL_AGENTS_OWNER_ID;
}
function attentionPath(userId: string) {
  if (!attentionOwner() || userId !== attentionOwner())
    throw new SafeError(
      "Notifications are available only to this installation's owner.",
    );
  return userDataFile("attention", userId);
}
export async function readAttention(userId: string): Promise<AttentionState> {
  return (
    (await readEncryptedJson<AttentionState>(attentionPath(userId))) ?? {
      startedAt: Date.now(),
      checkpoints: {},
      events: {},
      agents: {},
    }
  );
}
export async function updateAttention<T>(
  userId: string,
  change: (state: AttentionState) => Promise<T> | T,
) {
  const file = attentionPath(userId);
  return runInSequence(file, async () => {
    const state = await readAttention(userId);
    const result = await change(state);
    for (const [id, event] of Object.entries(state.events))
      if (
        event.readAt &&
        event.deliveredAt &&
        event.at < Date.now() - 7 * 86_400_000
      )
        delete state.events[id];
    await writeEncryptedJson(file, state);
    return result;
  });
}
