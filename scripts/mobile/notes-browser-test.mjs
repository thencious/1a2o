// Exercise the same editor document via the web route and Android's offline assets.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import {
  chromium,
  expect,
} from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { editorDocument } from "../../apps/web/utils/todo/editor-document.ts";
import { touchGestures } from "./hold.mjs";

const root = resolve(import.meta.dirname, "../..");
const assets = resolve(root, "apps/web/public/open-todo-zero");
const output = resolve(root, ".context/qa/phone-interaction");
await mkdir(output, { recursive: true });
const manifest = JSON.parse(
  await readFile(resolve(assets, "offline-assets.json"), "utf8"),
);
const tasks = ["Design review", "Packing list", "Recipes"].map((title, i) => ({
  id: `note-${i}`,
  title,
  createdAt: Date.now() - i * 60_000,
  notes: `# ${title}\n\nSample note ${i}`,
}));
const state = {
  workspace: "notes",
  revision: "demo",
  tasks,
  aiAvailable: false,
  preferences: {},
};
const template = await readFile(resolve(assets, "notes.html"), "utf8");
const documentHtml = editorDocument(template, manifest.version, state);
if (process.argv.includes("--fixture")) {
  await writeFile(resolve(output, "notes.html"), documentHtml);
  process.exit(0);
}

const browser = await chromium.launch({
  channel: process.env.SCREENSHOT_BROWSER || "msedge",
});
try {
  for (const offline of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 393, height: 736 },
      isMobile: true,
      hasTouch: true,
      colorScheme: "dark",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const path = offline
      ? "/open-todo-zero/notes.html?offline=1"
      : "/api/user/todo/app?workspace=notes";
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://localhost:3999") return route.abort();
      if (url.pathname === "/test")
        return route.fulfill({
          contentType: "text/html",
          body: `<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{display:block;border:0;width:100%;height:100dvh}</style>
      <script>localStorage.setItem("zenro.notes.v1",JSON.stringify(${JSON.stringify(tasks)}));window.addEventListener("message",e=>{if(e.data?.channel==="inbox-todo")e.source.postMessage({channel:"inbox-todo-result",id:e.data.id,data:{revision:"demo"}},location.origin)})</script>
      <iframe data-workspace-editor src="${path}"></iframe>`,
        });
      if (url.pathname === "/api/user/todo/app" && !offline)
        return route.fulfill({ contentType: "text/html", body: documentHtml });
      if (url.pathname === "/api/user/todo/state" && !offline)
        return route.fulfill({ json: state });
      const file = url.pathname.replace(
        `/workspace-editor/${manifest.version}/`,
        "/open-todo-zero/",
      );
      if (file.startsWith("/open-todo-zero/")) {
        if (!manifest.assets.includes(file)) {
          errors.push(`Missing offline asset ${file}`);
          return route.abort();
        }
        return route.fulfill({
          body: await readFile(
            resolve(assets, file.slice("/open-todo-zero/".length)),
          ),
          contentType:
            {
              ".html": "text/html",
              ".js": "text/javascript",
              ".mjs": "text/javascript",
              ".css": "text/css",
              ".woff2": "font/woff2",
            }[extname(file)] ?? "application/octet-stream",
        });
      }
      return offline
        ? route.abort()
        : route.fulfill({ json: { enabled: false } });
    });
    await page.goto("http://localhost:3999/test");
    const frame = page.frameLocator("iframe");
    const notes = frame.locator(".note-row");
    const editor = frame.locator(".cm-content");
    const list = frame.locator(".task-pane");
    const back = async () => {
      const handled = await page
        .frames()[1]
        .evaluate(
          () =>
            !window.dispatchEvent(new Event("1a2o:back", { cancelable: true })),
        );
      assert(handled, "Android Back must be handled in the editor");
    };
    const { hold, swipe } = await touchGestures(page);
    const mode = offline ? "offline" : "online";
    await expect(notes).toHaveCount(3);
    await expect(list).toHaveJSProperty("inert", false);
    await expect(editor).toBeHidden();
    await page.screenshot({ path: resolve(output, `${mode}-notes.png`) });
    await swipe(notes.nth(1));
    await expect(frame.locator("#selection-tools")).toBeHidden();
    await notes.nth(0).tap();
    await expect(editor).toBeVisible();
    await expect(editor).toContainText("Sample note 0");
    await page.screenshot({ path: resolve(output, `${mode}-editor.png`) });
    await back();
    await expect(editor).toBeHidden();
    await hold(notes.nth(1));
    await expect(frame.locator("#selection-tools")).toBeVisible();
    await hold(notes.nth(2));
    await expect(frame.locator(".note-row.selected")).toHaveCount(2);
    await notes.nth(2).tap();
    await expect(frame.locator(".note-row.selected")).toHaveCount(1);
    await back();
    await expect(frame.locator("#selection-tools")).toBeHidden();
    for (const [width, height] of [
      [320, 560],
      [812, 298],
      [412, 743],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(list).toHaveJSProperty("inert", false);
      await notes.first().tap();
      await expect(frame.locator("#back-to-notes")).toBeVisible();
      await expect(editor).toBeVisible();
      const overflow = await page
        .frames()[1]
        .evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      assert(!overflow, `${mode} editor overflow at ${width} x ${height}`);
      await frame.locator("#back-to-notes").tap();
      await expect(editor).toBeHidden();
    }
    await frame.locator("#new-note").tap();
    await expect(editor).toBeVisible();
    await editor.tap();
    await page.keyboard.insertText("Morning ideas");
    await expect(editor).toContainText("Morning ideas");
    await back();
    await expect(notes).toHaveCount(4);
    await expect(notes.first()).toContainText("Morning ideas");
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "PASS",
      mode,
      "Notes list, hold, tap, scroll, Back, rotation and creation",
    );
  }
} finally {
  await browser.close();
}
