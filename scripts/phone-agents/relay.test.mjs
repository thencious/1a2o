import { env } from "node:process";
import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { testRelay } from "./relay-fixture.mjs";
import { createHost } from "./host.mjs";
import {
  connectPhone,
  pairPhone,
} from "../../apps/web/utils/agents/phone/client.mjs";
import {
  openInvite,
  randomKey,
} from "../../apps/web/utils/agents/phone/protocol.mjs";

async function until(fn, limit = 6000) {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > limit)
      throw new Error(`Relay condition timed out: ${fn.toString()}`);
    await delay(25);
  }
}
test("a real Worker routes one authorized phone, reconnects, and loses access on revocation", {
  skip:
    !env.MINIFLARE_MODULE &&
    "Set MINIFLARE_MODULE to a local Miniflare install",
  timeout: 45_000,
}, async (t) => {
  const relay = await testRelay();
  let saved = [],
    desktop,
    remote,
    unexpected = 0;
  const packets = [];
  const panel = {
    id: randomUUID(),
    thread: randomUUID(),
    title: "Private project title",
  };
  const agents = {
    list: async () => [panel],
    open() {
      unexpected++;
    },
  };
  const pc = (args) => {
    const socket = relay.pc(args);
    socket.on("message", (p) => packets.push(p.toString()));
    return socket;
  };
  const host = () =>
    createHost({
      config: relay.config,
      agents,
      devices: saved,
      connect: pc,
      save: async (data) => {
        saved = structuredClone(data);
      },
    });
  t.after(async () => {
    remote?.close();
    desktop?.close();
    await delay(100);
    await relay.dispose();
  });
  desktop = host();
  const invite = await desktop.invite();
  await until(() => desktop.status().invitation?.online);
  const info = openInvite(invite.link);
  const invalid = relay.pc({
    url: `${relay.config.url}/v1/${relay.config.tenant}/pc`,
    headers: {
      "X-Device": "0".repeat(64),
      Authorization: `Bearer ${"a".repeat(64)}`,
    },
  });
  assert.match((await once(invalid, "error"))[0].message, /403/);
  const otherTenant = relay.phone({ ...info, tenant: randomKey() });
  assert.match((await once(otherTenant, "error"))[0].message, /403/);
  const wrongRole = relay.phone({ ...info, grant: relay.config.signature });
  assert.match((await once(wrongRole, "error"))[0].message, /403/);
  const bad = relay.phone({ ...info, token: randomKey() });
  assert.match((await once(bad, "error"))[0].message, /503/);
  let stored;
  const device = await pairPhone(
    info,
    "Test phone",
    (d) => {
      stored = d;
    },
    relay.phone,
  );
  assert.deepEqual(device, stored);
  await until(() => desktop.status().devices[0]?.online);
  const messages = [];
  remote = connectPhone({
    device,
    connect: relay.phone,
    notify: (data) => messages.push(data),
  });
  await until(() => messages.some((m) => m.type === "panels"));
  assert.deepEqual(messages.find((m) => m.type === "panels").panels, [panel]);
  assert.equal(saved[0].confirmed, true);
  assert.equal(desktop.status().devices[0].active, true);
  assert.equal(desktop.status().invitation, null);
  const replay = relay.phone(info);
  assert.match((await once(replay, "error"))[0].message, /503/);
  messages.length = 0;
  desktop.close();
  await until(() => messages.some((m) => m.type === "offline"));
  assert.equal(
    remote.request({ type: "send", text: "Do not queue this" }),
    false,
  );
  desktop = host();
  await until(() => messages.some((m) => m.type === "panels"));
  await desktop.revoke(invite.id);
  await until(() => messages.at(-1)?.type === "revoked");
  assert.equal(remote.request({ type: "list" }), false);
  assert.equal(saved.length, 0);
  assert.equal(unexpected, 0);
  assert.ok(!packets.join("").includes(device.key));
  assert.ok(!packets.join("").includes(panel.title));
  assert.ok(!packets.join("").includes(device.token));
});
