// End-to-end with a throwaway profile, local Worker, D1 and HTTPS certificate.
// No user profile, production worker, or external networking is used.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempDisposable, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  chromium,
  expect,
} from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { atomicWrite } from "../../apps/web/utils/storage/files.mjs";
import {
  localKey,
  seal,
  unpackCloudState,
  unseal,
} from "../../apps/web/utils/todo/cloud-sync-core.mjs";
import { startTestWorker } from "./worker-fixture.mjs";

const id = () => randomBytes(32).toString("hex");
const hash = (x) => createHash("sha256").update(x).digest("hex");
const root = await mkdtempDisposable(resolve(tmpdir(), "onea2o-events-"));
const file = (...parts) => resolve(root.path, ...parts);
let service, replacement, browser, host, app;
async function stopPC() {
  if (!host || host.exitCode !== null) return;
  const done = once(host, "exit");
  host.kill();
  await done;
}
try {
  const openssl = process.env.OPENSSL_CLI || "openssl";
  execFileSync(
    openssl,
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      "tls.key",
      "-out",
      "tls.crt",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=IP:127.0.0.1,DNS:localhost",
    ],
    { cwd: root.path, windowsHide: true, stdio: "ignore", timeout: 15000 },
  );
  const [httpsKey, httpsCert] = await Promise.all(
    ["tls.key", "tls.crt"].map((n) => readFile(file(n), "utf8")),
  );
  service = await startTestWorker({ https: true, httpsKey, httpsCert });
  const { call, secret, url } = service;
  const hostEnv = {
    ...process.env,
    EMAIL_ENCRYPT_SECRET: id(),
    EMAIL_ENCRYPT_SALT: id(),
    NODE_EXTRA_CA_CERTS: file("tls.crt"),
    NO_PROXY: "127.0.0.1,localhost",
    no_proxy: "127.0.0.1,localhost",
  };
  const key = localKey(hostEnv),
    namespace = randomUUID(),
    ownerId = "synthetic";
  const client = {
    key: id(),
    url: url.origin,
    namespace,
    token: id(),
    deviceId: id(),
    events: true,
  };
  const doc = (workspace) => hash(`${namespace}:${workspace}`);
  const hostFile = file(".context/todo", `${hash(ownerId)}-notes.json`);
  const statusFile = file(".context/sync/status.json");
  const openLocal = async () =>
    JSON.parse(unseal(await readFile(hostFile, "utf8"), key, "v1:"));
  const status = async () =>
    JSON.parse(await readFile(statusFile, "utf8").catch(() => "{}"));
  const save = async (state) =>
    atomicWrite(hostFile, seal(JSON.stringify(state), key, "v1:"));
  const cloudKey = Buffer.from(client.key, "hex");
  const docUrl = `/v1/documents/${doc("notes")}`;
  const cloud = async () =>
    unpackCloudState((await (await call(docUrl)).json()).payload, cloudKey);
  const state = (title) => ({
    revision: randomUUID(),
    tasks: [
      {
        id: "sample",
        title,
        notes: title,
        createdAt: 1,
        updatedAt: Date.now(),
      },
    ],
  });
  const initial = state("Before editing");
  await save(initial);
  await atomicWrite(
    file(".context/sync/config.enc"),
    seal(JSON.stringify({ ...client, ownerId, token: secret }), key, "v1:"),
  );
  const grant = await call(`/v1/devices/${client.deviceId}`, {
    method: "PUT",
    body: { token: client.token, docs: [doc("tasks"), doc("notes")] },
  });
  assert.equal(grant.status, 200);
  function startPC() {
    host = spawn(
      process.execPath,
      [resolve(import.meta.dirname, "worker.mjs"), "--root", root.path],
      { env: hostEnv, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
    );
    host.stderr.on("data", (m) => console.error(m.toString().slice(0, 150)));
  }
  startPC();
  await expect
    .poll(
      async () => {
        const s = await status();
        return s.connected && s.workspaces?.notes?.revision;
      },
      { timeout: 15000 },
    )
    .toBe(initial.revision);
  assert.equal((await cloud()).tasks[0].title, "Before editing");
  const assets = resolve(
    import.meta.dirname,
    "../../apps/web/public/open-todo-zero",
  );
  browser = await chromium.launch({
    channel: process.argv[2] || "msedge",
    headless: true,
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const requests = [],
    errors = [];
  let localOnline = false;
  const streams = new Set();
  const hostStatus = async () => ({
    enabled: true,
    running: true,
    live: true,
    origin: client.url,
    workspaces: (await status()).workspaces,
  });
  app = createServer(async (req, res) => {
    const path = req.url;
    const send = (type, body, status = 200) =>
      res.writeHead(status, { "Content-Type": type }).end(body);
    if (path === "/screen")
      return send(
        "text/html",
        '<script src="/open-todo-zero/workspace-runtime.js"></script><script src="/open-todo-zero/browser-cloud-client.js"></script>',
      );
    if (path === "/api/user/todo/sync/connection")
      return send(
        "application/json",
        JSON.stringify({ enabled: true, ...client }),
      );
    if (localOnline && path === "/api/user/todo/sync")
      return send("application/json", JSON.stringify(await hostStatus()));
    if (localOnline && path === "/api/user/todo/sync?watch=1") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
      });
      streams.add(res);
      res.on("close", () => streams.delete(res));
      res.write("data: " + JSON.stringify(await hostStatus()) + "\n\n");
      return;
    }
    if (localOnline && path.startsWith("/api/user/todo/state?workspace=")) {
      const state = path.endsWith("notes")
        ? await openLocal()
        : { revision: "initial", tasks: [] };
      return send("application/json", JSON.stringify(state));
    }
    if (path.startsWith("/api/")) return send("text/plain", "Offline", 503);
    if (!/^\/open-todo-zero\/[\w.-]+\.m?js$/.test(path))
      return send("text/plain", "", 404);
    return send(
      "text/javascript",
      await readFile(resolve(assets, path.split("/").at(-1))),
    );
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const page = await context.newPage();
  if (process.env.SYNC_DEBUG_TEST) {
    page.on("console", (m) =>
      console.log(
        "browser",
        m
          .text()
          .replace(/[a-f0-9]{48,}/gi, "[id]")
          .slice(0, 240),
      ),
    );
    page.on("requestfailed", (r) =>
      console.log(
        "failed",
        new URL(r.url()).pathname.split("/").slice(0, 3).join("/"),
        r.failure()?.errorText,
      ),
    );
    page.on("response", (r) =>
      console.log(
        r.status(),
        new URL(r.url()).pathname.split("/").slice(0, 3).join("/"),
      ),
    );
    page.on("websocket", (ws) =>
      console.log("subscription", new URL(ws.url()).pathname),
    );
  }
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (r) => {
    if (r.url().startsWith(`${url.origin}/v1/documents/`))
      requests.push(r.method());
  });
  const localTitle = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("zenro.notes.v1") || "[]")[0]?.title,
    );
  const edit = (title) =>
    page.evaluate((title) => {
      const value = JSON.parse(localStorage.getItem("zenro.notes.v1"));
      Object.assign(value[0], { title, notes: title, updatedAt: Date.now() });
      localStorage.setItem("zenro.notes.v1", JSON.stringify(value));
      window.Onea2oCloud.changed("notes");
    }, title);
  await page.goto(`http://127.0.0.1:${app.address().port}/screen`);
  if (process.env.SYNC_DEBUG_TEST) {
    await delay(1800);
    console.log(
      errors,
      await page.evaluate(() => [
        window.Onea2oCloud?.status("notes")?.state,
        !!window.Onea2oCloud,
        localStorage.length,
      ]),
    );
  }
  await expect.poll(localTitle, { timeout: 14000 }).toBe("Before editing");
  await delay(500);
  const pcEdit = state("Typing on desktop");
  await save(pcEdit);
  await expect.poll(localTitle, { timeout: 5000 }).toBe("Typing on desktop");
  console.log("PC save reached the standalone phone client by WebSocket.");
  await edit("Typing on mobile");
  await expect
    .poll(async () => (await openLocal()).tasks[0].title, { timeout: 5500 })
    .toBe("Typing on mobile");
  console.log("Mobile save reached the desktop encrypted snapshot.");
  await delay(700);
  const checked = (await status()).workspaces.notes.checkedAt;
  const requestCount = requests.length;
  await delay(18_000);
  assert.equal(requests.length, requestCount, "Browser polled while idle");
  assert.equal(
    (await status()).workspaces.notes.checkedAt,
    checked,
    "PC polled while idle",
  );
  console.log(
    "Both clients passed the old 15-second interval without a document request.",
  );
  await stopPC();
  await edit("Edit with PC offline");
  await expect
    .poll(async () => (await cloud()).tasks[0].title, { timeout: 6000 })
    .toBe("Edit with PC offline");
  startPC();
  await expect
    .poll(async () => (await openLocal()).tasks[0].title, { timeout: 13000 })
    .toBe("Edit with PC offline");
  assert.equal(
    (await call(`/v1/devices/${client.deviceId}`, { method: "DELETE" })).status,
    200,
  );
  await expect
    .poll(() => page.evaluate(() => window.Onea2oCloud.status("notes").state))
    .toBe("revoked");
  await edit("Unshared local edit");
  await delay(1200);
  assert.equal((await cloud()).tasks[0].title, "Edit with PC offline");
  assert.equal(await localTitle(), "Unshared local edit");
  assert.deepEqual(errors, []);
  console.log(
    "Restart caught the missed edit. A revoked client kept its draft local.",
  );
  // An account change must replace both connections without restarting
  // either editor or allowing another write to the original service.
  replacement = await startTestWorker({ https: true, httpsKey, httpsCert });
  const head = await (await call(docUrl)).json();
  const seeded = await replacement.call(docUrl, {
    method: "PUT",
    body: {
      rev: head.rev,
      payload: head.payload,
      parent: null,
    },
  });
  assert.equal(seeded.status, 200);
  const previousProcess = host.pid;
  const freshClient = { ...client, url: replacement.url.origin, token: id() };
  const freshHost = { ...freshClient, ownerId, token: replacement.secret };
  const access = await replacement.call(`/v1/devices/${client.deviceId}`, {
    method: "PUT",
    body: {
      token: freshClient.token,
      docs: [doc("tasks"), doc("notes")],
    },
  });
  assert.equal(access.status, 200);
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'import {verifyChanges} from "./channel.mjs";await verifyChanges(JSON.parse(process.env.SYNTHETIC_CONFIG));',
    ],
    {
      cwd: import.meta.dirname,
      windowsHide: true,
      timeout: 25000,
      env: { ...hostEnv, SYNTHETIC_CONFIG: JSON.stringify(freshHost) },
    },
  );
  await atomicWrite(
    file(".context/sync/config.enc"),
    seal(JSON.stringify(freshHost), key, "v1:"),
  );
  await save(state("After account change"));
  const readNew = async () =>
    unpackCloudState(
      (await (await replacement.call(docUrl)).json()).payload,
      cloudKey,
    );
  await expect
    .poll(async () => (await readNew()).tasks[0].title, { timeout: 18000 })
    .toBe("After account change");
  assert.equal(host.pid, previousProcess);
  assert.equal(host.exitCode, null);
  Object.assign(client, freshClient);
  await page.evaluate(() => window.Onea2oCloud.hydrateAll());
  await expect
    .poll(localTitle, { timeout: 12000 })
    .toBe("After account change");
  await edit("Final edit on new service");
  await expect
    .poll(async () => (await openLocal()).tasks[0].title, { timeout: 8000 })
    .toBe("Final edit on new service");
  assert.equal((await cloud()).tasks[0].title, "Edit with PC offline");
  assert.deepEqual(errors, []);
  console.log(
    "PC and browser switched in place. The old service received no later edits.",
  );
  const cloudReads = [];
  page.on("request", (r) => {
    if (r.url().startsWith(replacement.url.origin + "/v1/documents/"))
      cloudReads.push(r.method());
  });
  // Simulate the local host becoming reachable while the same editor stays open.
  localOnline = true;
  await page.evaluate(() => {
    window.lastHostRevision = null;
    window.addEventListener("onea2o-host-revision", ({ detail }) => {
      if (detail.workspace === "notes")
        window.lastHostRevision = detail.revision;
    });
    return window.Onea2oCloud.hydrateAll();
  });
  await expect
    .poll(() => page.evaluate(() => window.Onea2oCloud.hostLive()))
    .toBe(true);
  const fromDesktop = state("Via local host");
  await save(fromDesktop);
  await expect
    .poll(async () => (await status()).workspaces.notes.revision)
    .toBe(fromDesktop.revision);
  const message = await hostStatus();
  for (const stream of streams)
    stream.write("data: " + JSON.stringify(message) + "\n\n");
  await expect
    .poll(() => page.evaluate(() => window.lastHostRevision))
    .toBe(fromDesktop.revision);
  assert.equal(streams.size, 1);
  await delay(500);
  assert.deepEqual(cloudReads, []);
  localOnline = false;
  for (const stream of streams) stream.end();
  await expect.poll(localTitle, { timeout: 10000 }).toBe("Via local host");
  assert.deepEqual(errors, []);
  console.log(
    "A healthy host took over with one local event stream and no browser cloud reads. Direct sync resumed when it went offline.",
  );
} finally {
  await browser?.close();
  app?.close();
  await stopPC();
  await service?.dispose();
  await replacement?.dispose();
  await root.remove();
}
