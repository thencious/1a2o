import { NextRequest } from "next/server";
import { describe, it, expect, vi } from "vitest";
import { labelRuleItems } from "@/utils/automation/local-rules-service";
import { getCalendarMonth } from "@/utils/calendar/month-service";
import { createScopedLogger } from "@/utils/logger";
import { GET } from "./route";

vi.mock("@/utils/calendar/month-service", () => ({
  getCalendarMonth: vi.fn(),
}));
vi.mock("@/utils/automation/local-rules-service", () => ({
  labelRuleItems: vi.fn(),
}));
vi.mock("@/utils/middleware", () => ({
  withAuth:
    (_name: string, handler: (req: NextRequest) => Promise<Response>) =>
    (req: NextRequest) =>
      handler(
        Object.assign(req, {
          auth: { userId: "owner" },
          logger: createScopedLogger("test-month"),
        }),
      ),
}));

describe("calendar sync rule fields", () => {
  it.each([
    ["Timed", "2026-12-19T10:00:00Z"],
    ["All day", undefined],
    ["Timed", "invalid"],
  ] as const)("supplies %s to classification and workflow filters (modified %s)", async (timing, modifiedAt) => {
    const start = "2026-12-20T00:00:00Z";
    const end = "2026-12-21T00:00:00Z";
    const account = "owner@example.org";
    const allDay = timing === "All day";
    vi.mocked(getCalendarMonth).mockResolvedValue({
      warnings: [],
      calendars: [
        {
          id: "key",
          calendarId: "work",
          connectionId: "connection",
          name: "Work",
          accountEmail: account,
          provider: "google",
          writable: true,
          primary: true,
        },
      ],
      events: [
        {
          id: "review",
          calendarKey: "key",
          title: "Review",
          description: "Budget",
          location: "",
          start: allDay ? start.slice(0, 10) : start,
          end: allDay ? end.slice(0, 10) : end,
          allDay,
          guests: ["guest@example.org"],
          etag: "v1",
          modifiedAt,
          editable: true,
          recurring: false,
          descriptionLocked: false,
        },
      ],
    });
    vi.mocked(labelRuleItems).mockResolvedValue({ "key:review": ["Project"] });
    const url = new URL("http://localhost/api/user/calendar/month");
    url.search = new URLSearchParams({ start, end }).toString();
    const response = await GET(new NextRequest(url));
    expect(response.status).toBe(200);
    const [, domain, rows, , metadata] =
      vi.mocked(labelRuleItems).mock.lastCall!;
    expect(domain).toBe("calendars");
    expect(rows).toMatchObject([{ id: "key:review", account, timing }]);
    expect(metadata?.(rows[0])).toMatchObject({
      itemId: "key:review",
      account,
      timing,
      network: "google",
      email: "guest@example.org",
      time: modifiedAt && modifiedAt !== "invalid" ? Date.parse(modifiedAt) : 0,
    });
    expect((await response.json()).events[0].ruleLabels).toEqual(["Project"]);
  });
});
