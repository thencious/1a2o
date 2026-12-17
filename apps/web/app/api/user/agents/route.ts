import { after, NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { localAgentsRequest } from "@/utils/agents/service";
import { capturePanelUsage } from "@/utils/ai-usage/server";

export const GET = withAuth("agents/state", async (request) => {
  const userId = request.auth.userId;
  const state = await localAgentsRequest(userId, "/state");
  after(() => capturePanelUsage(userId));
  return NextResponse.json(state, {
    headers: { "Cache-Control": "private, no-store" },
  });
});
