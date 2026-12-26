import type { CalendarMonth } from "@/utils/calendar/month-types";

// The month response and the background observer describe the same event.
// Whether it is safe to run historical actions depends on the timestamp,
// independent of which fields are available for filters and labels.
export function calendarItems(
  month: Pick<CalendarMonth, "events" | "calendars">,
) {
  const calendars = new Map(month.calendars.map((c) => [c.id, c]));
  return month.events.map((event) => {
    const calendar = calendars.get(event.calendarKey);
    return {
      event,
      fields: {
        itemId: `${event.calendarKey}:${event.id}`,
        calendarKey: event.calendarKey,
        eventId: event.id,
        calendarId: calendar?.calendarId,
        connectionId: calendar?.connectionId,
        etag: event.etag,
        account: calendar?.accountEmail,
        network: calendar?.provider,
        title: event.title,
        start: event.start,
        end: event.end,
        timing: event.allDay ? "All day" : "Timed",
        email: event.guests.length === 1 ? event.guests[0] : undefined,
      },
    };
  });
}
