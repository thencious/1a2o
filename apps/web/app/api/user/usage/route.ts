import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { getAiUsage } from "@/utils/ai-usage/server";
import { validDate } from "@/utils/ai-usage/metrics";

export const GET = withAuth("ai-usage", async (request) => {
  const day =
    request.nextUrl.searchParams.get("date") ||
    new Date().toISOString().slice(0, 10);
  if (!validDate(day))
    return NextResponse.json(
      { error: "Choose a valid UTC date." },
      { status: 400 },
    );
  return NextResponse.json(await getAiUsage(request.auth.userId, day), {
    headers: { "Cache-Control": "private, no-store" },
  });
});
