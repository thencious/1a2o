import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { syncProtocol } from "../../apps/web/public/open-todo-zero/sync-events.mjs";
import { startTestWorker } from "./worker-fixture.mjs";

const { WebSocket } = createRequire(
  new URL("../../apps/web/package.json", import.meta.url),
)("ws");

const id = () => randomBytes(32).toString("hex");
test("real Worker broadcasts only committed revisions to authorized devices and stops a revoked socket", {
  skip:
    !process.env.MINIFLARE_MODULE &&
    "Set MINIFLARE_MODULE to a local Miniflare install",
  timeout: 30_000,
}, async (t) => {
  const server = await startTestWorker();
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await server.dispose();
  });
  const { call, secret, url } = server;
  const doc = id(),
    second = id(),
    device = id(),
    token = id();
  const docUrl = `/v1/documents/${doc}`;
  const grant = { docs: [doc, second], token };
  const deviceUrl = `/v1/devices/${device}`;
  const subscribe = (value, origin = "http://localhost:3000") => {
    const socket = new WebSocket(
      `ws://${url.host}/v1/changes`,
      value ? [syncProtocol, `access.${value}`] : [syncProtocol],
      { origin, headers: value ? {} : { Authorization: `Bearer ${secret}` } },
    );
    sockets.push(socket);
    return socket;
  };
  assert.equal(
    (await call(deviceUrl, { method: "PUT", body: grant })).status,
    200,
  );
  assert.match((await once(subscribe(id()), "error"))[0].message, /401/);
  assert.match(
    (await once(subscribe(token, "https://untrusted.invalid"), "error"))[0]
      .message,
    /403/,
  );
  const pc = subscribe(),
    mobile = subscribe(token),
    messages = [],
    desktop = [];
  mobile.on("message", (raw) => messages.push(raw.toString()));
  pc.on("message", (raw) => desktop.push(raw.toString()));
  await Promise.all([once(pc, "open"), once(mobile, "open")]);
  const ping = once(mobile, "message");
  mobile.send(":ping");
  assert.equal(String((await ping)[0]), ":pong");
  messages.length = 0;
  const payload = "sync1:THIS_MUST_NEVER_APPEAR_IN_A_NOTIFICATION";
  const body = { rev: "pc", parent: null, payload };
  const heard = once(mobile, "message");
  assert.equal((await call(docUrl, { method: "PUT", body })).status, 200);
  await heard;
  assert.deepEqual(JSON.parse(messages[0]), { doc, rev: "pc" });
  const same = await call(docUrl, { headers: { "If-None-Match": '"pc"' } });
  assert.equal(same.status, 304);
  assert.equal(await same.text(), "");
  assert.equal((await call(docUrl, { method: "PUT", body })).status, 200);
  assert.equal(
    (await call(docUrl, { method: "PUT", body: { ...body, rev: "stale" } }))
      .status,
    409,
  );
  const other = once(pc, "message");
  assert.equal(
    (await call(`/v1/documents/${id()}`, { method: "PUT", body })).status,
    200,
  );
  await other;
  const mobileEvent = once(mobile, "message");
  assert.equal(
    (
      await call(docUrl, {
        method: "PUT",
        token,
        body: { ...body, parent: "pc", rev: "phone" },
      })
    ).status,
    200,
  );
  await mobileEvent;
  await delay(70);
  assert.deepEqual(
    messages.map((x) => JSON.parse(x)),
    [
      { doc, rev: "pc" },
      { doc, rev: "phone" },
    ],
  );
  assert.ok(desktop.every((x) => !x.includes(payload) && !x.includes(token)));
  const revoke = once(mobile, "close");
  assert.equal((await call(deviceUrl, { method: "DELETE" })).status, 200);
  assert.equal((await revoke)[0], 4003);
  assert.match((await once(subscribe(token), "error"))[0].message, /401/);
  const readOnly = once(pc, "close");
  pc.send(JSON.stringify({ doc, rev: "spoofed" }));
  assert.equal((await readOnly)[0], 1008);
  const leaving = subscribe();
  await once(leaving, "open");
  const closed = once(leaving, "close", { signal: AbortSignal.timeout(3000) });
  leaving.close(1000);
  assert.equal((await closed)[0], 1000);
});
