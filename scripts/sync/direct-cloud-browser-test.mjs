import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { setGlobalProxyFromEnv } from "node:http";
import { resolve } from "node:path";
import {
  chromium,
  expect,
} from "../../apps/web/node_modules/@playwright/test/index.mjs";
import {
  localKey,
  packCloudState,
  unpackCloudState,
  unseal,
} from "../../apps/web/utils/todo/cloud-sync-core.mjs";
import { applyWindowsProxy } from "../local-openrouter/windows-proxy.mjs";

applyWindowsProxy(process.env);
if (process.env.HTTPS_PROXY || process.env.https_proxy)
  setGlobalProxyFromEnv(process.env);
process.loadEnvFile("apps/web/.env.local");
const parent = JSON.parse(
  unseal(await readFile(".context/sync/config.enc", "utf8"), localKey(), "v1:"),
);
const config = {
  url: parent.url,
  events: parent.events === true,
  namespace: randomUUID(),
  key: randomBytes(32).toString("hex"),
  token: randomBytes(32).toString("hex"),
  deviceId: randomBytes(32).toString("hex"),
};
const id = (workspace) =>
  createHash("sha256").update(`${config.namespace}:${workspace}`).digest("hex");
async function api(path, method = "GET", body) {
  const response = await fetch(config.url + path, {
    method,
    redirect: "error",
    headers: {
      Authorization: `Bearer ${parent.token}`,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20000),
  });
  assert(response.ok, `Cloud test request ${response.status}`);
  return response.json();
}
// Let a supervising test runner remove only its own synthetic rows.
process.send?.({
  fixture: { device: config.deviceId, docs: [id("tasks"), id("notes")] },
});
await api(`/v1/devices/${config.deviceId}`, "PUT", {
  token: config.token,
  docs: [id("tasks"), id("notes")],
});
const task = {
    id: "direct-task",
    title: "Direct cloud task",
    notes: "Fictional data",
    priority: "important",
    createdAt: Date.now() - 60000,
    updatedAt: Date.now() - 60000,
    order: 0,
  },
  note = {
    id: "direct-note",
    title: "Direct cloud note",
    notes: "# Direct cloud note\n\nOriginal fictional text",
    createdAt: Date.now() - 60000,
    updatedAt: Date.now() - 60000,
  };
for (const [workspace, tasks] of [
  ["tasks", [task]],
  ["notes", [note]],
]) {
  const state = { revision: randomUUID(), tasks };
  await api(`/v1/documents/${id(workspace)}`, "PUT", {
    rev: state.revision,
    parent: null,
    payload: packCloudState(state, Buffer.from(config.key, "hex")),
  });
}
const root = resolve("apps/web/public/open-todo-zero"),
  browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const requests = [];
  async function client(phone = false) {
    const context = await browser.newContext({
      viewport: phone
        ? { width: 393, height: 851 }
        : { width: 1150, height: 820 },
      isMobile: phone,
      hasTouch: phone,
    });
    await context.addInitScript(
      (config) =>
        localStorage.setItem(
          "1a2o.cloud.connection.v1",
          JSON.stringify(config),
        ),
      config,
    );
    await context.route("http://127.0.0.1:3997/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.startsWith("/api/"))
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: '{"error":"Host switched off"}',
        });
      const file =
        path === "/account/todo"
          ? resolve(root, "offline.html")
          : resolve(root, `.${path.replace("/open-todo-zero", "")}`);
      if (!file.startsWith(root) || !existsSync(file)) return route.abort();
      const ext = file.split(".").pop();
      return route.fulfill({
        body: readFileSync(file),
        contentType:
          {
            html: "text/html; charset=utf-8",
            js: "text/javascript; charset=utf-8",
            mjs: "text/javascript; charset=utf-8",
            css: "text/css; charset=utf-8",
          }[ext] || "application/octet-stream",
      });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (request.url().startsWith(config.url))
        requests.push(request.headers()["authorization"]);
    });
    await page.goto("http://127.0.0.1:3997/account/todo");
    return { context, page, errors };
  }
  const one = await client(),
    frame = one.page.frameLocator("#workspace");
  await frame
    .getByRole("button", { name: "Direct cloud task", exact: true })
    .waitFor();
  await frame
    .getByRole("checkbox", { name: "Complete Direct cloud task", exact: true })
    .click();
  await one.page.getByRole("button", { name: "Notes", exact: true }).click();
  await frame.getByRole("button", { name: /Direct cloud note/ }).waitFor();
  await frame.getByRole("button", { name: /Direct cloud note/ }).click();
  const editor = frame.locator('.cm-editor [contenteditable="true"]');
  await editor.fill(
    "Direct cloud note\n\nChanged while the PC is completely off.",
  );
  const cloud = async (workspace) =>
    unpackCloudState(
      (await api(`/v1/documents/${id(workspace)}`)).payload,
      Buffer.from(config.key, "hex"),
    );
  await expect
    .poll(
      async () =>
        (await cloud("tasks")).tasks.find((item) => item.id === task.id)
          ?.completedAt,
      { timeout: 15000 },
    )
    .toBeTruthy();
  await expect
    .poll(
      async () =>
        (await cloud("notes")).tasks.some((item) =>
          item.notes.includes("PC is completely off"),
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  const two = await client(true);
  await expect
    .poll(
      async () =>
        two.page.evaluate(() =>
          JSON.parse(localStorage.getItem("zenro.notes.v1") || "[]").some(
            (item) => item.notes.includes("PC is completely off"),
          ),
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  await expect
    .poll(
      () =>
        two.page.evaluate(
          () =>
            JSON.parse(localStorage.getItem("still.tasks.v1") || "[]")[0]
              ?.completedAt,
        ),
      { timeout: 15000 },
    )
    .toBeTruthy();
  if (config.events) {
    await editor.fill("Direct cloud note\n\nLive change from a second device.");
    await expect
      .poll(
        () =>
          two.page.evaluate(() =>
            JSON.parse(localStorage.getItem("zenro.notes.v1") || "[]").some(
              (item) => item.notes.includes("Live change from a second device"),
            ),
          ),
        { timeout: 9000 },
      )
      .toBe(true);
  }
  await api(`/v1/devices/${config.deviceId}`, "DELETE");
  await editor.fill(
    "Direct cloud note\n\nRevoked device keeps this locally only.",
  );
  await expect
    .poll(() =>
      one.page.evaluate(() =>
        localStorage.getItem("zenro.notes.v1")?.includes("Revoked device"),
      ),
    )
    .toBe(true);
  await expect
    .poll(
      async () =>
        frame
          .locator("body")
          .evaluate(() => window.Onea2oCloud?.status("notes")?.state),
      { timeout: 15000 },
    )
    .toBe("revoked");
  assert(
    !(await cloud("notes")).tasks.some((item) =>
      item.notes.includes("Revoked device"),
    ),
  );
  assert(
    (
      await one.page.evaluate(() => localStorage.getItem("zenro.notes.v1"))
    ).includes("Revoked device"),
  );
  assert(
    requests
      .filter(Boolean)
      .every((value) => value === `Bearer ${config.token}`),
  );
  assert.deepEqual(one.errors, []);
  assert.deepEqual(two.errors, []);
  console.log(
    "PASS: actual cloud encrypted edits with every host API unavailable; a fresh independent browser retrieves both updated workspaces directly; revoked device cannot change cloud; rejected edit remains safely local.",
  );
} finally {
  await browser.close();
  await api(`/v1/devices/${config.deviceId}`, "DELETE");
}
