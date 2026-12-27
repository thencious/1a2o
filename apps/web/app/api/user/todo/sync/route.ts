import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { getCloudSyncStatus } from "@/utils/todo/cloud-sync";
import { streamSyncStatus } from "@/utils/todo/sync-stream";

export const GET = withAuth("todo/sync", async (request) => {
  const status = await getCloudSyncStatus(request.auth.userId);
  if (request.nextUrl.searchParams.get("watch") === "1") {
    if (!status.enabled || !status.live)
      return new Response(null, { status: 204 });
    return streamSyncStatus(request.auth.userId, request.signal);
  }
  return NextResponse.json(status, {
    headers: { "Cache-Control": "private, no-store" },
  });
});
