import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { calendarMonthRange } from "@/utils/actions/calendar-month.validation";
import { getCalendarMonth } from "@/utils/calendar/month-service";

import { calendarItems } from "@/utils/automation/calendar-context";
import { labelRuleItems } from "@/utils/automation/local-rules-service";

export const maxDuration = 180;
export const GET = withAuth("calendar/month", async (request) => {
  const range = calendarMonthRange.safeParse(
    Object.fromEntries(request.nextUrl.searchParams),
  );
  if (!range.success)
    return NextResponse.json(
      { error: "Choose a valid month range." },
      { status: 400 },
    );
  const data = await getCalendarMonth(
    request.auth.userId,
    range.data.start,
    range.data.end,
    request.logger,
  );
  const rows = calendarItems(data);
  const byId = new Map(rows.map((r) => [r.fields.itemId, r]));
  const labels = await labelRuleItems(
    request.auth.userId,
    "calendars",
    rows.map(({ event, fields }) => ({
      id: fields.itemId,
      title: fields.title,
      account: fields.account,
      network: fields.network,
      timing: fields.timing,
      text: `${event.description}\n${event.location}\n${event.guests.join(", ")}\n${event.start} — ${event.end}`,
      version: event.etag,
    })),
    undefined,
    (item) => {
      const row = byId.get(item.id);
      if (!row) return;
      const time = Date.parse(row.event.modifiedAt ?? "");
      return { ...row.fields, time: Number.isFinite(time) ? time : 0 };
    },
    request.logger,
  );
  const tagged = {
    ...data,
    events: rows.map(({ event, fields }) => ({
      ...event,
      ruleLabels: labels[fields.itemId] ?? [],
      ruleLabel: labels[fields.itemId]?.[0] ?? null,
    })),
  };
  return NextResponse.json(tagged, {
    headers: { "Cache-Control": "private, no-store" },
  });
});
