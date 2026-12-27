import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { randomKey } from "../../apps/web/utils/agents/phone/protocol.mjs";
import { testRelay } from "./relay-fixture.mjs";
import { createHost } from "./host.mjs";
import { pairingDisplay } from "./display.mjs";

async function until(test) {
  for (let i = 0; i < 300; i++) {
    if (test()) return;
    await delay(20);
  }
  throw new Error("The display channel did not reach its expected state");
}

test("the scanner can ask only its own PC to display a QR, with an empty response", {
  skip:
    !process.env.MINIFLARE_MODULE &&
    "Set MINIFLARE_MODULE to a local Miniflare install",
  timeout: 30_000,
}, async (t) => {
  const relay = await testRelay();
  const token = randomKey();
  const target = relay.display(token);
  function notify(headers = {}, method = "POST") {
    return fetch(target.endpoint, {
      method,
      headers: {
        Authorization: "Bearer " + target.display,
        "X-Device": target.channel,
        ...headers,
      },
    });
  }
  t.after(async () => {
    await delay(80);
    await relay.dispose();
  });
  assert.equal((await notify()).status, 503);
  let calls = 0;
  const host = createHost({
    config: relay.config,
    connect: relay.pc,
    devices: [],
    save: async () => {},
    display: { token, show: () => calls++ },
  });
  try {
    await until(() => host.status().scanner);
    for (const credential of [
      "0".repeat(64),
      relay.config.signature,
      relay.config.grant,
    ]) {
      assert.equal(
        (await notify({ Authorization: "Bearer " + credential })).status,
        403,
      );
    }
    assert.equal(
      (await notify({ "X-Device": relay.display(randomKey()).channel })).status,
      403,
    );
    assert.equal((await notify({ Origin: "https://example.org" })).status, 403);
    assert.equal((await notify({}, "GET")).status, 403);
    assert.equal(calls, 0);
    const result = await notify();
    assert.equal(result.status, 204);
    assert.equal(await result.text(), "");
    await until(() => calls === 1);
    await notify();
    await delay(50);
    assert.equal(calls, 1);
    assert.equal(host.status().invitation, null);
    assert.deepEqual(host.status().devices, []);
  } finally {
    host.close();
  }
});

test("automatic QR display never replaces or revokes a manual invitation", async () => {
  for (const reused of [true, false]) {
    let pending = { id: "invite", online: true };
    let windows = 0,
      closes = 0;
    const host = {
      invite: async ({ reuse }) => {
        assert.ok(reuse);
        return { id: "invite", reused };
      },
      status: () => ({ invitation: pending }),
      cancelInvite: (id) => {
        assert.equal(id, "invite");
        pending = null;
        closes++;
      },
    };
    const display = pairingDisplay(host, async (_invite, shown) => {
      windows++;
      shown(() => {});
      await delay(25);
    });
    const done = display.open();
    await until(() => display.visible());
    await display.open();
    await done;
    assert.equal(display.visible(), false);
    assert.equal(windows, 1);
    assert.equal(closes, Number(!reused));
    assert.equal(!!pending, reused);
  }
});

test("accepting on the phone or replacing the invitation dismisses the desktop QR and leaves any new invite alone", async () => {
  for (const next of [null, { id: "another", online: true }]) {
    let pending = { id: "invite", online: true };
    const display = pairingDisplay(
      {
        invite: async () => pending,
        status: () => ({ invitation: pending }),
        cancelInvite: () => assert.fail("must not remove a new invitation"),
      },
      async (_invite, shown) => new Promise((close) => shown(close)),
    );
    const done = display.open();
    await until(() => display.visible());
    pending = next;
    await done;
    assert.equal(display.visible(), false);
  }
});
