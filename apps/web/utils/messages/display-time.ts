export function messageDisplayTime(value: string, includeTimeForOlder = false) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: includeTimeForOlder ? "2-digit" : undefined,
        minute: includeTimeForOlder ? "2-digit" : undefined,
        year:
          includeTimeForOlder && date.getFullYear() !== new Date().getFullYear()
            ? "numeric"
            : undefined,
      });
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
