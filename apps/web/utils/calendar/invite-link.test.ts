import { describe, expect, it } from "vitest";
import { generalInviteDraft, meetingLink } from "./invite-link";

const event = {
  title: "Coffee & plans",
  start: "2027-05-14T18:00:00.000Z",
  end: "2027-05-14T18:30:00.000Z",
  allDay: false,
  timezone: "America/Los_Angeles",
  location: "Café #2, Main & Oak",
  description: "Private details for my eyes only",
  guests: ["private@example.org"],
  calendarId: "private-calendar-id",
};
const url = "https://meet.google.com/abc-defg-hij";

describe("general invitation drafts", () => {
  it("uses only the saved provider link and the reviewed title and local time", () => {
    const draft = generalInviteDraft(
      { ...event, conference: "google_meet" },
      url,
    );
    expect(draft).toContain(event.title);
    expect(draft).toContain("11:00");
    expect(draft).toContain("11:30");
    expect(draft).toContain(url);
    expect(draft).not.toContain(event.location);
    expect(draft).not.toContain(event.description);
    expect(draft).not.toContain(event.calendarId);
    expect(draft).not.toContain(event.guests[0]);
  });
  it("preserves a reviewed existing link without adding a second one", () => {
    const draft = generalInviteDraft({
      ...event,
      conference: "none",
      location: url,
    });
    expect(draft?.split("\n").at(-1)).toBe(url);
    expect(draft).not.toContain("calendar.google.com");
  });
  it("never substitutes a location or a placeholder for a pending conference", () => {
    expect(
      generalInviteDraft({
        ...event,
        conference: "google_meet",
        location: url,
      }),
    ).toBeNull();
    expect(
      generalInviteDraft(
        { ...event, conference: "zoom" },
        "http://example.org",
      ),
    ).toBeNull();
    expect(
      meetingLink("https://name:password@example.org/link"),
    ).toBeUndefined();
  });
  it("pre-fills a standalone calendar event without leaking notes, IDs, or guests", () => {
    const draft = generalInviteDraft(event)!;
    const add = new URL(draft.slice(draft.indexOf("https://")));
    expect(add.origin + add.pathname).toBe(
      "https://calendar.google.com/calendar/r/eventedit",
    );
    expect(Object.fromEntries(add.searchParams)).toEqual({
      action: "TEMPLATE",
      text: event.title,
      location: event.location,
      dates: "20270514T180000Z/20270514T183000Z",
      stz: event.timezone,
      etz: event.timezone,
    });
    expect(draft).not.toContain(event.description);
  });
  it("uses exclusive end dates on the calendar but displays the actual all-day date", () => {
    const draft = generalInviteDraft({
      ...event,
      start: "2027-05-14",
      end: "2027-05-15",
      allDay: true,
    })!;
    expect(draft.split("\n")[1]).toContain("May 14");
    expect(draft.split("\n")[1]).not.toContain("15");
    expect(decodeURIComponent(draft)).toContain("dates=20270514/20270515");
  });
});
