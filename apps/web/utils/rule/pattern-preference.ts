import "server-only";
import { atomicWrite, readJson } from "@/utils/storage/files.mjs";
import { userDataFile } from "@/utils/storage/encrypted-json";

function preference(userId: string) {
  return userDataFile("automation", userId, "-sender-learning");
}

export async function senderLearningEnabled(userId: string) {
  return (await readJson(preference(userId), true)) === true;
}

export async function saveSenderLearning(userId: string, enabled: boolean) {
  await atomicWrite(preference(userId), JSON.stringify(enabled));
  return { enabled };
}

// Keep explicit rules and sender corrections, even while automatic learning is paused.
export function shouldApplySenderPattern(
  item: { source?: string | null; exclude: boolean },
  enabled: boolean,
) {
  return enabled || item.exclude || item.source !== "AI";
}
