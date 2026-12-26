import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { calendarEventTarget } from "@/utils/actions/calendar-month.validation";
import { getMonthWriteTarget } from "@/utils/calendar/month-service";
import { meetingLink } from "@/utils/calendar/invite-link";

const target = calendarEventTarget.omit({ etag: true });

export const GET = withAuth("calendar/conference", async (request) => {
  const parsed = target.safeParse(
    Object.fromEntries(request.nextUrl.searchParams),
  );
  if (!parsed.success)
    return NextResponse.json(
      { error: "Choose a calendar event." },
      { status: 400 },
    );

  const { connectionId, calendarId, eventId } = parsed.data;
  const { provider, calendar } = await getMonthWriteTarget(
    request.auth.userId,
    connectionId,
    calendarId,
    request.logger,
  );
  if (calendar.provider !== "google")
    return NextResponse.json(
      { error: "Choose a Google calendar." },
      { status: 400 },
    );

  // Meet can still be provisioning after a successful insert. Only read
  // the saved event so a slow response can never cause a second write.
  const event = await provider.readEvent(calendar, eventId);
  return NextResponse.json(
    { conferenceUrl: meetingLink(event.conferenceUrl) ?? null },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
