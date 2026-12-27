import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/env";
import { readRuns, takeDraft } from "@/utils/automation/workspace-store";
import { SafeError } from "@/utils/error";
import { withError } from "@/utils/middleware";

// A loopback call by the paired Agents host. There is no workspace session on
// the phone. The only draft type this route can display or consume is agents.draft.
export const POST = withError("agents/phone/drafts", async (request) => {
  const owner = env.LOCAL_AGENTS_OWNER_ID;
  const denied = () => new SafeError("Agent drafts are not available.", 403);
  if (
    env.LOCAL_AGENTS_ENABLED !== "true" ||
    !owner ||
    !env.INTERNAL_API_KEY ||
    request.headers.get("host") !== "127.0.0.1:3000" ||
    request.headers.has("origin")
  )
    throw denied();
  const actual = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(
    "Bearer " +
      createHmac("sha256", env.INTERNAL_API_KEY)
        .update("1a2o/phone-agent-drafts/v1")
        .digest("hex"),
  );
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    throw denied();
  const { thread, change } = z
    .object({
      thread: z.uuid(),
      change: z
        .strictObject({
          draftId: z.string().regex(/^[a-f0-9]{64}$/),
          dismiss: z.boolean(),
        })
        .optional(),
    })
    .parse(await request.json());
  const drafts = (await readRuns(owner)).flatMap((run) =>
    run.action === "agents.draft" &&
    run.status === "draft" &&
    run.draft?.target === thread
      ? [
          {
            id: run.id,
            target: thread,
            domain: "agents",
            action: "agents.draft",
            name: run.name,
            text: run.draft.text,
          },
        ]
      : [],
  );
  const headers = { "Cache-Control": "private, no-store" };
  if (!change) return NextResponse.json(drafts, { headers });
  if (!drafts.some((d) => d.id === change.draftId))
    throw new SafeError("That draft is no longer available.", 409);
  return NextResponse.json(
    await takeDraft(owner, change.draftId, "agents.draft", change.dismiss),
    { headers },
  );
});
