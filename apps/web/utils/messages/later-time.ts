import { TZDate } from "@date-fns/tz";
import { resolveMessageSendTime } from "./scheduled-time";

export type ScheduledMessagePreview = {
  id: string;
  text: string;
  sendAt: Date | string;
  updatedAt: Date | string;
  timezone: string;
  status: string;
  failure: string | null;
};

const two = (n: number) => String(n).padStart(2, "0");
export function pickerValues(date: Date) {
  return {
    day: two(date.getMonth() + 1) + two(date.getDate()),
    clock: two(date.getHours()) + two(date.getMinutes()),
    year: date.getFullYear(),
  };
}

export function scheduledRowTime(
  sendAt: Date | string,
  timezone: string,
  now = new Date(),
) {
  const at = new TZDate(new Date(sendAt).getTime(), timezone);
  const today = new TZDate(now.getTime(), timezone);
  const day = (date: Date) =>
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = (day(at) - day(today)) / 86_400_000;
  let date = "";
  if (days === 1) date = "Tomorrow";
  else if (days >= 2 && days <= 6)
    date = new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      timeZone: timezone,
    }).format(at);
  else if (days !== 0) date = `${two(at.getMonth() + 1)} ${two(at.getDate())}`;
  const time = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(at);
  return { time, date };
}
export function compactLocalTime(
  day: string,
  clock: string,
  chosenYear: number | null,
  now: Date,
) {
  if (!/^\d{4}$/.test(day) || !/^\d{4}$/.test(clock)) return "";
  const today = pickerValues(now);
  const year = chosenYear ?? today.year + Number(day < today.day);
  return `${year}-${day.slice(0, 2)}-${day.slice(2)}T${clock.slice(0, 2)}:${clock.slice(2)}`;
}
export function getLaterSelection(
  input: {
    mode: "delay" | "date";
    hours: string;
    minutes: string;
    day: string;
    clock: string;
    year: number | null;
  },
  timezone: string,
  now = new Date(),
) {
  if (input.mode === "delay") {
    if (!/^\d*$/.test(input.hours) || !/^\d*$/.test(input.minutes))
      throw new Error("Enter whole hours and minutes.");
    const delayMinutes = Number(input.hours) * 60 + Number(input.minutes);
    if (
      !Number.isSafeInteger(delayMinutes) ||
      delayMinutes < 1 ||
      delayMinutes > 52_596_000
    )
      throw new Error(
        "Choose a delay of at least one minute and at most 100 years.",
      );
    return {
      when: { delayMinutes },
      at: new Date(now.getTime() + delayMinutes * 60_000),
    };
  }
  const localTime = compactLocalTime(input.day, input.clock, input.year, now);
  if (!localTime)
    throw new Error("Enter the date as MMDD and the time as HHMM.");
  return {
    when: { localTime },
    at: resolveMessageSendTime(localTime, timezone, now),
  };
}
