const shortDateFormats = {
  // Numeric hours avoid leading zeros (3:44 PM, not 03:44 PM).
  time: { hour: "numeric", minute: "2-digit" },
  date: { month: "short", day: "numeric" },
  clock: { hour: "2-digit", minute: "2-digit" },
  dateTime: {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  },
  dateTimeWithYear: {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    year: "numeric",
  },
  dateWithYear: { month: "short", day: "numeric", year: "numeric" },
} satisfies Record<string, Intl.DateTimeFormatOptions>;
// One formatter per presentation across Mail and Messages. Never create one per row.
const shortDateFormatters = new Map<
  keyof typeof shortDateFormats,
  Intl.DateTimeFormat
>();

export function shortDateFormatter(kind: keyof typeof shortDateFormats) {
  let formatter = shortDateFormatters.get(kind);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(undefined, shortDateFormats[kind]);
    shortDateFormatters.set(kind, formatter);
  }
  return formatter;
}
