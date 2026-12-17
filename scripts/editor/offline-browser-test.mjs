import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { chromium } from "../../apps/web/node_modules/@playwright/test/index.mjs";

// Serve only the assembled service worker and static assets. No live user data,
// local app sessions, registered devices or external APIs participate.
const web = resolve(import.meta.dirname, "../../apps/web");
const build = resolve(web, process.argv[2] || ".next-candidate");
const mime = {
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".html": "text/html",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};
const downloads = new Map();
const missing = new Set();
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(
    new URL(req.url, "http://localhost").pathname,
  );
  if (path === "/") {
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.end('<!doctype html><link rel="icon" href="data:,">');
  }
  const isStatic = path.startsWith("/_next/static/");
  const root = isStatic ? resolve(build, "static") : resolve(web, "public");
  const file = resolve(root, isStatic ? path.slice(14) : `.${path}`);
  try {
    if (!file.startsWith(root + sep)) throw new Error("Invalid asset");
    const bytes = await readFile(
      path === "/sw.js" ? resolve(build, "sw.js") : file,
    );
    res.writeHead(200, {
      "Content-Type": mime[extname(path)] || "application/octet-stream",
    });
    downloads.set(path, (downloads.get(path) || 0) + 1);
    res.end(bytes);
  } catch {
    missing.add(path);
    res.writeHead(404);
    res.end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({
    channel: process.platform === "win32" ? "msedge" : undefined,
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.setDefaultTimeout(10000);
  await page.goto(url);
  await page.evaluate(async () => {
    const now = Date.now();
    for (const key of ["zenro.notes.v1", "still.tasks.v1"]) {
      localStorage.setItem(
        key,
        JSON.stringify([
          {
            id: "fixture",
            title: "Offline example",
            priority: "important",
            notes: "# Offline example\n- First",
            createdAt: now,
            updatedAt: now,
          },
        ]),
      );
    }
    await navigator.serviceWorker.register("/sw.js");
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, {
    timeout: 60000,
  });
  assert.deepEqual([...missing], []);
  const { assets } = JSON.parse(
    await readFile(
      resolve(web, "public/open-todo-zero/offline-assets.json"),
      "utf8",
    ),
  );
  for (const asset of assets) assert.equal(downloads.get(asset), 1, asset);
  // No server can satisfy the following navigations, even in browsers whose
  // offline simulation doesn't affect requests made inside a service worker.
  server.close();
  server.closeAllConnections();
  await context.setOffline(true);
  for (const [route, key] of [
    ["notes", "zenro.notes.v1"],
    ["todo", "still.tasks.v1"],
  ]) {
    await page.goto(`${url}/example/${route}`);
    const frame = page.frameLocator("#workspace");
    if (route === "todo")
      await frame
        .getByRole("button", { name: "Offline example", exact: true })
        .click();
    const field = frame.locator(".cm-content");
    await field.click();
    await field.press("Control+End");
    await page.keyboard.insertText(" offline edit");
    await page.waitForFunction(
      (key) => localStorage.getItem(key)?.includes("offline edit"),
      key,
    );
    assert.equal(await frame.locator("button.editor-tool").count(), 9);
    const toggle = frame.locator("#source-toggle");
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    assert.match(await field.innerText(), /First offline edit/);
    await toggle.click();
  }
  assert.deepEqual(errors, []);
  console.log(
    "Offline editing passed for Tasks and Notes.",
    downloads.size,
    "precache requests,",
    assets.length,
    "shared workspace assets.",
  );
} finally {
  if (missing.size)
    console.error("Missing static resources:", [...missing].slice(0, 10));
  server.close();
  await browser?.close();
}
