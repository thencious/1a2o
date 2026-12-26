import type { SaveMonthEvent } from "@/utils/actions/calendar-month.validation";

export function meetingLink(value?: string | null) {
  if (!value || !/^https:\/\/\S+$/i.test(value.trim())) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url.href;
  } catch {
    return;
  }
}

type InviteDetails = Pick<
  SaveMonthEvent,
  "title" | "start" | "end" | "timezone" | "location" | "allDay" | "conference"
>;

// Share only the reviewed fields. A provider's event URL may require access
// to the organizer's calendar, and private notes must stay on that calendar.
export function generalInviteDraft(
  event: InviteDetails,
  conferenceUrl?: string,
) {
  const online =
    event.conference === "google_meet" || event.conference === "zoom";
  const link = meetingLink(online ? conferenceUrl : event.location);
  if (online && !link) return null;
  const when = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: event.allDay ? "UTC" : event.timezone,
    ...(!event.allDay && {
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }),
  }).formatRange(
    new Date(event.start),
    // Calendar all-day end dates are exclusive.
    new Date(Date.parse(event.end) - (event.allDay ? 1 : 0)),
  );
  const heading = `${event.title}\n${when}`;
  if (link) return `${heading}\n${link}`;

  const stamp = (date: string) =>
    date.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const add = new URL("https://calendar.google.com/calendar/r/eventedit");
  add.search = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${stamp(event.start)}/${stamp(event.end)}`,
    location: event.location,
    ...(!event.allDay &&
      event.timezone && { stz: event.timezone, etz: event.timezone }),
  }).toString();
  return `${heading}\n${event.location}\nAdd to calendar: ${add.href}`;
}
