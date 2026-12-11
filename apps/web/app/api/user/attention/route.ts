import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { attentionOwner, readAttention } from "@/utils/attention/store";
import { attentionCounts } from "@/utils/attention/policy";
import { readDesktopActivation } from "@/utils/attention/desktop-activation.mjs";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import {
  healthPath,
  readHealth,
  healthWarnings,
} from "@/utils/attention/inbound-health.mjs";

export const GET = withAuth("attention", async (request) => {
  if (request.auth.userId !== attentionOwner())
    return NextResponse.json({ enabled: false, counts: {}, through: 0 });
  const state = await readAttention(request.auth.userId);
  return NextResponse.json(
    {
      enabled: true,
      inboundWarnings: healthWarnings(
        readHealth(healthPath(localWorkspaceRoot(), request.auth.userId)),
        Date.now(),
      ),
      counts: attentionCounts(state),
      through: Date.now(),
      activation: readDesktopActivation(localWorkspaceRoot()),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
