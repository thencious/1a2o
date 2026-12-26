import { NextResponse } from "next/server";
import { z } from "zod";
import { withAuth } from "@/utils/middleware";
import { calendarMonthRange } from "@/utils/actions/calendar-month.validation";
import { ownsWorkspace } from "@/utils/automation/workspace-store";
import { mailboxProvider, ruleMailbox } from "@/utils/automation/mail-target";
import { getCalendarMonth } from "@/utils/calendar/month-service";
import { isMicrosoftProvider } from "@/utils/email/provider-types";
import { flattenOutlookFolders } from "@/utils/outlook/folders";
import type { Logger } from "@/utils/logger";

const querySchema = z.union([
  calendarMonthRange.and(z.object({ type: z.literal("events") })),
  z.object({
    type: z.enum(["mail", "labels", "folders"]),
    account: z.string().min(1).max(256),
    search: z.string().trim().max(250).optional(),
    selected: z.string().max(2500).optional(),
  }),
]);
export type RuleTargetOptions = Awaited<ReturnType<typeof getData>>;
export const GET = withAuth("rule-targets", async (request) => {
  const userId = request.auth.userId;
  if (!ownsWorkspace(userId))
    return NextResponse.json(
      { error: "Workspace unavailable." },
      { status: 403 },
    );
  const query = querySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams),
  );
  if (!query.success)
    return NextResponse.json(
      { error: "Choose a valid destination." },
      { status: 400 },
    );
  return NextResponse.json(await getData(userId, query.data, request.logger), {
    headers: { "Cache-Control": "private, no-store" },
  });
});

async function getData(
  userId: string,
  query: z.infer<typeof querySchema>,
  logger: Logger,
) {
  if (query.type === "events") {
    const data = await getCalendarMonth(userId, query.start, query.end, logger);
    const calendars = new Map(
      data.calendars.map((c) => [c.id, c.accountEmail]),
    );
    return data.events.map((e) => ({
      id: `${e.calendarKey}:${e.id}`,
      title: [e.title || "Untitled event", calendars.get(e.calendarKey)]
        .filter(Boolean)
        .join(" · "),
      start: e.start,
    }));
  }
  const account = await ruleMailbox(userId, query.account);
  const provider = await mailboxProvider(account, logger);
  if (query.type === "labels") {
    return (await provider.getLabels())
      .filter((l) => l.type !== "system")
      .map((l) => ({
        id: l.name,
        title: l.name,
        color: l.color?.backgroundColor,
      }));
  }
  if (query.type === "folders") {
    if (!isMicrosoftProvider(account.account.provider)) return [];
    return flattenOutlookFolders(await provider.getFolders()).map((f) => ({
      id: f.id,
      title: f.path,
    }));
  }
  const { messages } = await provider.getMessagesWithPagination({
    maxResults: 40,
    query: query.search || undefined,
    includeDrafts: false,
  });
  const selected = query.selected;
  if (selected && !query.search && !messages.some((m) => m.id === selected)) {
    const previous = await provider.getMessage(selected).catch(() => null);
    if (previous) messages.unshift(previous);
  }
  return messages.map((m) => ({
    id: m.id,
    title: [m.headers.subject || "(no subject)", m.headers.from]
      .filter(Boolean)
      .join(" · "),
  }));
}
