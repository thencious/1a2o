import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { runInSequence } from "@/utils/storage/files.mjs";
import {
  calendarVisibility,
  applyCalendarVisibility,
  type CalendarVisibility,
  type changeCalendarVisibility,
} from "./visibility";
import type { z } from "zod";

export async function getCalendarVisibility(
  userId: string,
): Promise<CalendarVisibility> {
  const file = userDataFile("calendar-preferences", userId);
  const saved = await readEncryptedJson(file, { allowLegacy: true });
  return saved === undefined
    ? { visibleIds: null }
    : calendarVisibility.parse(saved);
}

export async function setCalendarVisibility(
  userId: string,
  change: z.infer<typeof changeCalendarVisibility>,
) {
  const file = userDataFile("calendar-preferences", userId);
  return runInSequence(file, async () => {
    const next = applyCalendarVisibility(
      await getCalendarVisibility(userId),
      change,
    );
    await writeEncryptedJson(file, next);
    return next;
  });
}
