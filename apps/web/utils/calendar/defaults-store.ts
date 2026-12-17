import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { runInSequence } from "@/utils/storage/files.mjs";
import {
  calendarDefaults,
  initialCalendarDefaults,
  type CalendarDefaults,
} from "./defaults";

export async function getCalendarDefaults(
  userId: string,
): Promise<CalendarDefaults> {
  const saved = await readEncryptedJson(
    userDataFile("calendar-defaults", userId),
  );
  return saved === undefined
    ? { ...initialCalendarDefaults }
    : calendarDefaults.parse(saved);
}

export async function setCalendarDefaults(
  userId: string,
  value: CalendarDefaults,
) {
  const parsed = calendarDefaults.parse(value);
  const file = userDataFile("calendar-defaults", userId);
  await runInSequence(file, () => writeEncryptedJson(file, parsed));
  return parsed;
}
