import "server-only";
import {
  readEncryptedJson,
  userDataFile,
  writeEncryptedJson,
} from "@/utils/storage/encrypted-json";
import { withFileLock } from "@/utils/storage/files.mjs";
import { mergeLabelColors, type LabelColors } from "./label-colors";
import type { LabelColorChange } from "@/utils/actions/workspace-rules.validation";

export async function readLabelColors(userId: string): Promise<LabelColors> {
  const file = userDataFile("automation", userId, "-label-colors");
  return (await readEncryptedJson<LabelColors>(file)) ?? {};
}

export function saveLabelColors(userId: string, changes: LabelColorChange[]) {
  const file = userDataFile("automation", userId, "-label-colors");
  return withFileLock(file, async () => {
    const colors = mergeLabelColors(await readLabelColors(userId), changes);
    await writeEncryptedJson(file, colors);
    return colors;
  });
}
