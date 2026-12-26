import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { senderLearningEnabled } from "@/utils/rule/pattern-preference";

export const GET = withAuth("user/sender-learning", async (request) =>
  NextResponse.json(
    { enabled: await senderLearningEnabled(request.auth.userId) },
    { headers: { "Cache-Control": "private, no-store" } },
  ),
);
