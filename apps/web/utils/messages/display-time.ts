import { shortDateFormatter } from "@/utils/short-date";

export function messageDisplayTime(value: string, includeTimeForOlder = false) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const now = new Date();
  if (date.toDateString() === now.toDateString())
    return shortDateFormatter("clock").format(date);
  if (!includeTimeForOlder) return shortDateFormatter("date").format(date);
  return date.getFullYear() === now.getFullYear()
    ? shortDateFormatter("dateTime").format(date)
    : shortDateFormatter("dateTimeWithYear").format(date);
}

export function formatScheduledMessageTime(
  sendAt: Date | string,
  timezone: string,
) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
    timeZoneName: "short",
  }).format(new Date(sendAt));
}
