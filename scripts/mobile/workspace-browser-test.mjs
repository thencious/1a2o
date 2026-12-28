// Exercise the actual workspace frame, dock and Android offer without accounts.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { basics, bundle, html, root } from "../screenshots/shared.mjs";
import { touchGestures } from "./hold.mjs";

const folder = resolve(root, ".context/phone-agents-qa");
await mkdir(folder, { recursive: true });
const source = `
  import {useState} from "react";
  import {createRoot} from "react-dom/client";
  import {SideNavWithTopNav} from "@/components/SideNavWithTopNav";
  import {workspaceTabName} from "@/utils/workspace/navigation";
  function Screen(){
    const [path,select] = useState("/test/messages");
    window.show=(href)=>{ window.selection=href; select(href.split("?")[0]); };
    window.route=path;
    return <SideNavWithTopNav defaultOpen={true} sidebarWidth={260} chatSidebarWidth={320} release="one">
      <section className="flex min-h-0 flex-1 flex-col p-3">
        <h1>{workspaceTabName(path) || path.split("/").pop()}</h1>
        <div data-list="" className="min-h-0 flex-1 overflow-y-auto">
          <div style={{height:1600}}/>
        </div>
        <input placeholder="Message" style={{height:42,borderRadius:14,background:"var(--ui-field)",paddingLeft:12}}/>
      </section>
    </SideNavWithTopNav>;
  }
  createRoot(document.getElementById("root")).render(<Screen/>);
`;
const script = await bundle({
  source,
  mocks: {
    ...basics,
    "next/navigation":
      "export const useRouter=()=>({push:window.show,replace:window.show});",
    "next/dynamic": "export default ()=>()=>null",
    "@/components/WorkspaceRetention": `
    export const useRevealWorkspace=()=>undefined;
    export const useWorkspaceHref=href=>href;
    export const useVisibleWorkspacePathname=()=>window.route;`,
    "@/hooks/useAppNavigation": `import {workspaceNavigation} from "@/utils/workspace/navigation";
    export const useNavigation=()=>workspaceNavigation({accountId:"test",scope:"all",rememberedHref:href=>href});`,
    "@/hooks/useSidebarAccount":
      "export const useSidebarAccount=()=>({isAllAccounts:true})",
    "@/hooks/useAttention":
      "export const useAttention=()=>({data:{counts:{mail:1}}})",
    "@/components/workspace/WorkspaceAlerts":
      "export const NavigationAlertDot=()=>null,WorkspaceAlerts=()=>null;",
    "@/components/SideNav": "export const SideNav=()=> <div data-desktop/>;",
    "@/components/SidebarTabNavigation":
      "export const SidebarTabNavigation=()=>null;",
    "@/components/AttentionRuntime": "export const AttentionRuntime=()=>null;",
    "@/components/PromptReviewHost": "export const PromptReviewHost=()=>null;",
    "@/components/SlashCommandRuntime":
      "export const SlashCommandRuntime=()=>null;",
    "@/components/SidebarRight": "export const SidebarRight=()=>null;",
    "@/components/CrispChat": "export default ()=>null;",
  },
});
const pageHtml = html(script);
if (process.argv[2] === "--fixture") {
  await writeFile(resolve(folder, "workspace-test.html"), pageHtml);
  process.exit(0);
}
const origin = "http://workspace.test";
const browser = await chromium.launch({
  channel: process.env.SCREENSHOT_BROWSER || "msedge",
  headless: true,
});
const errors = [];
async function workspace(userAgent, width, data) {
  const page = await browser.newPage({
    userAgent,
    viewport: { width, height: 780 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
    acceptDownloads: true,
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push(e.message));
  let loads = 0;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") {
      loads++;
      return route.fulfill({ contentType: "text/html", body: pageHtml });
    }
    if (url.pathname === "/api/mobile/update") {
      if (url.searchParams.has("download")) {
        assert.equal(url.searchParams.get("download"), data.android.sha256);
        return route.fulfill({
          contentType: "application/vnd.android.package-archive",
          headers: { "Content-Disposition": 'attachment; filename="test.apk"' },
          body: "test",
        });
      }
      return route.fulfill({ json: data });
    }
    return route.fulfill({ status: 204, body: "" });
  });
  await page.goto(origin);
  await page.getByRole("heading", { name: "Messages" }).waitFor();
  const dock = page.locator("[data-mobile-tabs]");
  const tap = async (name) =>
    page.getByRole("button", { name, exact: true }).tap();
  return { page, dock, tap, loads: () => loads };
}
try {
  const ua = "Android 1a2o-Android/1.2.2 1a2o-PhoneAgents/1";
  const android = { version: "1.2.3", code: 12, sha256: "a".repeat(64) };
  const { page, dock, tap } = await workspace(ua, 393, { web: "one", android });
  await page.getByRole("button", { name: "Update available" }).waitFor();
  await page.screenshot({ path: resolve(folder, "shared-workspace.png") });
  assert.equal(await dock.locator("button").count(), 7);
  assert.equal(await dock.getByRole("button", { name: "Home" }).count(), 0);
  assert.equal(await dock.getByRole("button", { name: "Contacts" }).count(), 0);
  const download = page.waitForEvent("download");
  await tap("Update available");
  assert.equal((await download).suggestedFilename(), "test.apk");
  await tap("Dismiss update");
  await tap("More");
  await tap("Contacts");
  await page.getByRole("heading", { name: "Contacts" }).waitFor();
  await tap("More");
  await tap("Pin Contacts");
  await dock.getByRole("button", { name: "Contacts" }).waitFor();
  await page.reload();
  await dock.getByRole("button", { name: "Contacts" }).waitFor();
  await tap("More");
  await tap("Unpin Contacts");
  await tap("More");
  assert.equal(await dock.getByRole("button", { name: "Contacts" }).count(), 0);
  await page.evaluate(() => window.show("/test/home"));
  await page.getByRole("heading", { name: "Mail" }).waitFor();
  assert.equal(
    await page.evaluate(() => window.selection),
    "/test/mail?accountScope=all&split=all",
  );
  const { hold } = await touchGestures(page);
  await hold(dock.getByRole("button", { name: "Tasks" }));
  await page.getByRole("menuitem", { name: "Move left" }).tap();
  await page.waitForFunction(() =>
    document
      .querySelector("[data-mobile-tabs]")
      .dataset.mobileTabs.includes("todo,calendars"),
  );
  assert.match(
    await page.evaluate(() =>
      localStorage.getItem("zenro:sidebar-tab-order:v1"),
    ),
    /"todo","calendars"/,
  );
  for (const [width, height] of [
    [320, 550],
    [393, 432],
    [811, 357],
    [1130, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await page.locator("[data-list]").evaluate((el) => (el.scrollTop = 1400));
    const geometry = await page.evaluate(() => {
      const box = (selector) =>
        document.querySelector(selector).getBoundingClientRect();
      return {
        bottom: box("[data-mobile-tabs]").bottom,
        right: box("[data-mobile-tabs]").right,
        available: box("[data-mobile-tabs]").top - box("input").bottom,
        scroll: document.body.scrollHeight,
      };
    });
    assert.ok(
      geometry.available >= 0 &&
        geometry.scroll <= height &&
        Math.abs(geometry.bottom - height) < 1 &&
        geometry.right <= width,
      JSON.stringify(geometry),
    );
  }
  await page.setViewportSize({ width: 393, height: 720 });
  await tap("Tasks");
  await page.getByRole("heading", { name: "Tasks" }).waitFor();
  await tap("More");
  await page.getByRole("button", { name: "Settings" }).waitFor();
  await page.screenshot({ path: resolve(folder, "shared-tools.png") });
  await tap("Settings");
  await page.getByRole("heading", { name: "settings" }).waitFor();
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent("1a2o:tab", { detail: "notes" })),
  );
  await page.getByRole("heading", { name: "Notes" }).waitFor();
  await tap("More");
  await tap("Usage");
  await page.getByRole("heading", { name: "usage" }).waitFor();
  await tap("Mail");
  assert.equal(
    await page.evaluate(() => window.selection),
    "/test/mail?accountScope=all&split=all",
  );
  const current = await workspace(`${ua} 1a2o-Updates/12`, 360, {
    web: "two",
    android,
  });
  const reloaded = current.page.waitForResponse(
    (response) => response.url() === `${origin}/`,
  );
  await current.tap("Update available");
  await reloaded;
  await current.page.waitForLoadState();
  assert.equal(current.loads(), 2);
  const desktop = await workspace("Chrome", 1250, { web: "one", android });
  await desktop.page.evaluate(() => window.show("/test/home"));
  await desktop.page.getByRole("heading", { name: "Home" }).waitFor();
  await desktop.page.locator("[data-desktop]").waitFor({ state: "attached" });
  assert.equal(await desktop.dock.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: workspace dock, reordering, keyboard height, rotation, More, Android return to Notes, desktop sidebar, APK download and web reload.",
  );
} finally {
  await browser.close();
}
