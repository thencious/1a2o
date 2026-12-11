import { withAuth } from "@/utils/middleware";
import { env } from "@/env";
import {
  browserExecutable,
  selectedBrowser,
  openBrowserLink,
  saveBrowser,
} from "@/utils/desktop-browser.mjs";

function available(userId: string) {
  return (
    process.platform === "win32" &&
    userId === (env.LOCAL_BEEPER_OWNER_ID || env.LOCAL_AGENTS_OWNER_ID)
  );
}
export const GET = withAuth("link-browser", async (request) =>
  Response.json(
    available(request.auth.userId)
      ? {
          selected: selectedBrowser(),
          choices: ["chrome", "msedge"].filter(browserExecutable),
        }
      : { choices: [] },
    { headers: { "Cache-Control": "no-store" } },
  ),
);
export const POST = withAuth("link-browser", async (request) => {
  if (
    !available(request.auth.userId) ||
    request.headers.get("origin") !== new URL(request.url).origin
  )
    return new Response(null, { status: 403 });
  const payload = await request.json().catch(() => null);
  if (typeof payload?.url === "string") {
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(
        new URL(request.url).hostname,
      )
    )
      return new Response(null, { status: 403 });
    if (!/^https?:\/\//i.test(payload.url))
      return new Response(null, { status: 400 });
    await openBrowserLink(payload.url);
    return new Response(null, { status: 204 });
  }
  const browser = payload?.browser;
  if (typeof browser !== "string" || !browserExecutable(browser))
    return new Response(null, { status: 400 });
  saveBrowser(browser);
  return Response.json({ selected: browser });
});
