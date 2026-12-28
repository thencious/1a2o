import assert from "node:assert/strict";
import { chromium } from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { basics, bundle, html } from "./shared.mjs";
import { mocks } from "./fixtures/message-mocks.mjs";
import { touchGestures } from "../mobile/hold.mjs";
import { mkdir, writeFile } from "node:fs/promises";

// Use the installed CSS, real components and synthetic accounts. Nothing leaves the browser.
const script = await bundle({
  entry: "scripts/screenshots/fixtures/messages-reply-entry.tsx",
  mocks: { ...basics, ...mocks },
});
const documentHtml = html(
  script,
  "#root{display:flex;flex-direction:column;height:100dvh;min-height:0}",
);
const folder = ".context/qa/phone-interaction";
await mkdir(folder, { recursive: true });
if (process.argv.includes("--fixture")) {
  await writeFile(`${folder}/messages.html`, documentHtml);
  process.exit(0);
}
const browser = await chromium.launch({ channel: process.argv[2] ?? "msedge" });
try {
  const context = await browser.newContext({
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    viewport: { width: 411, height: 802 },
    colorScheme: "dark",
  });
  const errors = [];
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => errors.push(error.message));
  const pixelData = await page.evaluate(() => {
    const el = document.createElement("canvas");
    el.width = 320;
    el.height = 560;
    return el.toDataURL().split(",")[1];
  });
  const url = "http://localhost:3996";
  let images = 0;
  await context.route("**/*", (route) => {
    const request = new URL(route.request().url());
    if (request.origin !== url) return route.abort();
    if (request.pathname === "/phone")
      return route.fulfill({ contentType: "text/html", body: documentHtml });
    if (request.pathname === "/api/user/messages/asset") {
      if (++images === 1) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        contentType: "image/png",
        body: Buffer.from(pixelData, "base64"),
      });
    }
    return route.abort();
  });
  await page.goto(`${url}/phone`);
  const button = (name) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const dialog = page.getByRole("dialog");
  const rows = page
    .getByRole("list", { name: "Conversations" })
    .getByRole("button");
  const { hold, swipe } = await touchGestures(page);
  await rows.first().waitFor();
  await page.screenshot({ path: `${folder}/messages.png` });
  assert.equal(await button("Select multiple").count(), 0);
  const tags = page.getByRole("group", { name: "Conversation tags" });
  assert.equal(await tags.isVisible(), false);
  await button("Show tags").tap();
  await tags.waitFor();
  await hold(tags.locator("[data-split-tab]").first());
  await page.getByRole("menuitem", { name: "Focus" }).waitFor();
  await page.keyboard.press("Escape");
  await button("Hide tags").tap();
  await swipe(rows.nth(1));
  assert.equal(await button("Cancel selection").count(), 0);
  await hold(rows.nth(0));
  await button("Cancel selection").waitFor();
  assert.equal(await button(/^Combine/).count(), 0);
  assert.equal(await page.getByRole("menu").count(), 0);
  await hold(rows.nth(1));
  await button("Combine conversations").waitFor();
  assert.equal(await page.getByRole("menu").count(), 0);
  await rows.nth(1).tap();
  assert.equal(await button(/^Combine/).count(), 0);
  await rows.nth(1).tap();
  await page.screenshot({ path: `${folder}/combine.png` });
  await button(/^Combine/).tap();
  await dialog.waitFor();
  const sizes = [
    [320, 622],
    [360, 467],
    [411, 802],
    [411, 537],
    [874, 299],
  ];
  async function check(w, h, preview) {
    await page.setViewportSize({ width: w, height: h });
    const result = await dialog.evaluate(async (node, preview) => {
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      );
      const r = node.getBoundingClientRect();
      const actions = [...node.querySelectorAll("button, a")];
      const img = node.querySelector("img")?.getBoundingClientRect();
      return {
        width:
          document.documentElement.scrollWidth <= innerWidth + 1 &&
          node.scrollWidth <= node.clientWidth + 1,
        actions: actions.every((btn) => {
          const b = btn.getBoundingClientRect();
          return b.left >= r.left - 1 && b.right <= r.right + 1;
        }),
        fullImage:
          !preview ||
          Boolean(
            img &&
              img.height > 0 &&
              img.top >= r.top - 1 &&
              img.bottom <= r.bottom + 1 &&
              img.bottom <= innerHeight + 1,
          ),
      };
    }, preview);
    assert.deepEqual(
      result,
      { width: true, actions: true, fullImage: true },
      `${preview ? "media" : "combine"} ${w} x ${h}`,
    );
  }
  for (const [w, h] of sizes) await check(w, h, false);
  await dialog.getByRole("button", { name: "Cancel" }).tap();
  await button("Cancel selection").tap();
  await page.setViewportSize({ width: 411, height: 802 });
  await page.evaluate(() => {
    const items = window.fixture.history.supported;
    items.splice(0, items.length, {
      ...items[0],
      text: "",
      attachments: [
        { index: 0, type: "img", name: "sample.png", mime: "image/png" },
      ],
    });
  });
  await rows.filter({ hasText: "Morgan Lee" }).first().tap();
  const open = button(/^Open image/);
  await page.waitForFunction(
    () =>
      document.querySelector('button[aria-label^="Open image"] img')
        ?.naturalWidth === 320,
  );
  assert.ok(images >= 2, "thumbnail retried an initial error");
  await open.tap();
  await dialog.locator("img").evaluate((img) => img.decode());
  for (const [w, h] of sizes) await check(w, h, true);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert(await open.isVisible());
  assert.deepEqual(errors, []);
  console.log(
    `PASS: touch selection, combine dialog, media retry and preview at ${sizes.length} phone sizes.`,
  );
} finally {
  await browser.close();
}
