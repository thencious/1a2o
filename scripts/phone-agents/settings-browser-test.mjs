// Synthetic desktop pairing screens only. No authentication or real host.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { chromium } from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { basics, bundle, html } from "../screenshots/shared.mjs";
import {
  createInvite,
  randomKey,
} from "../../apps/web/utils/agents/phone/protocol.mjs";
import { issueInstallation } from "./storage.mjs";

const dir = resolve(import.meta.dirname, "../../.context/phone-agents-qa");
await mkdir(dir, { recursive: true });
const script = await bundle({
  source: `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {PhoneAgentsSettings} from "./apps/web/app/(app)/settings/PhoneAgentsSettings";
    import {WorkspaceViewSetting} from "./apps/web/app/(app)/settings/WorkspaceViewSetting";
    createRoot(document.getElementById("root")).render(<div className="space-y-5 p-5">
      <div className="rounded-xl border bg-card"><WorkspaceViewSetting section="agents"/></div>
      <PhoneAgentsSettings/>
    </div>);`,
  mocks: basics,
});
const browser = await chromium.launch({
  channel: process.env.SCREENSHOT_BROWSER ?? "msedge",
  headless: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 850, height: 675 },
    colorScheme: "dark",
  });
  const errors = [];
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(error.message));
  const installation = issueInstallation(
    "wss://relay.example.org",
    randomKey(),
  );
  const info = await createInvite(installation);
  let status = { configured: false };
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== "http://localhost:3996") return route.abort();
    if (url.pathname === "/settings")
      return route.fulfill({ contentType: "text/html", body: html(script) });
    if (url.pathname !== "/api/user/agents/phone")
      return route.fulfill({ status: 404 });
    if (request.method() === "PUT") status = { configured: true, devices: [] };
    if (request.method() === "POST") {
      status.invitation = { id: "invitation", online: true };
      return route.fulfill({
        json: { ...status.invitation, link: info.link, expires: info.expires },
      });
    }
    if (request.method() === "DELETE")
      status = { configured: true, devices: [] };
    return route.fulfill({ json: status });
  });
  await page.goto("http://localhost:3996/settings");
  await page.getByText("Import relay invitation").waitFor();
  await page.screenshot({ path: resolve(dir, "setup.png") });
  await page.locator('input[type="file"]').setInputFiles({
    name: "setup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(installation)),
  });
  await page.getByRole("button", { name: "Connect relay" }).click();
  await page.getByRole("button", { name: "Pair phone" }).click();
  const qr = page.getByRole("img", { name: /One-use/ });
  await qr.waitFor();
  await page.screenshot({ path: resolve(dir, "settings.png") });
  await qr.screenshot({ path: resolve(dir, "test-code.png") });
  await page.setViewportSize({ width: 360, height: 760 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.screenshot({
    path: resolve(dir, "settings-narrow.png"),
    fullPage: true,
  });
  status = {
    configured: true,
    devices: [
      {
        id: "invitation",
        name: "Example phone",
        online: true,
        active: true,
        confirmed: true,
        created: Date.now(),
      },
    ],
  };
  await page.getByText("Example phone connected.").waitFor();
  assert.equal(await qr.count(), 0);
  await page.setViewportSize({ width: 850, height: 580 });
  await page.screenshot({ path: resolve(dir, "paired.png") });
  await page.getByRole("button", { name: "Disconnect" }).click();
  await page
    .getByRole("dialog")
    .or(page.getByRole("alertdialog"))
    .getByRole("button", { name: "Disconnect" })
    .click();
  await page
    .getByRole("button", { name: "Disconnect" })
    .waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  console.log(
    "Phone access import, QR pairing, narrow layout, confirmation and revoke passed.",
  );
} finally {
  await browser.close();
}
