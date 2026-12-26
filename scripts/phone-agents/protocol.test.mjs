import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createInvite,
  openInvite,
  enrollPhone,
  readEnrollment,
  createSession,
  randomKey,
  relayUrl,
} from "../../apps/web/utils/agents/phone/protocol.mjs";

const base = {
  url: "wss://agents.example.org",
  tenant: randomKey(),
  grant: "a".repeat(64),
};

test("only the PC with the pending invitation can open the phone's new credentials", async () => {
  const invite = await createInvite(base);
  const qr = openInvite(invite.link);
  const { device, packet } = await enrollPhone(qr, "My phone");
  assert.deepEqual(await readEnrollment(invite, packet), {
    key: device.key,
    token: device.token,
    name: "My phone",
  });
  for (const sensitive of [device.key, device.token, "My phone"]) {
    assert.ok(!invite.link.includes(sensitive));
    assert.ok(!packet.includes(sensitive));
  }
  await assert.rejects(readEnrollment(await createInvite(base), packet));
  await assert.rejects(
    readEnrollment({ ...invite, expires: Date.now() - 1 }, packet),
  );
  const wrong = await enrollPhone({ ...qr, proof: randomKey() }, "Unknown");
  await assert.rejects(readEnrollment(invite, wrong.packet));
});
test("links must target a secure, bare relay origin", () => {
  for (const bad of [
    "ws://localhost",
    "https://elsewhere",
    "wss://name:pass@host",
    "wss://host/path",
    "wss://host?key=secret",
    "wss://host/#bad",
  ]) {
    assert.throws(() => relayUrl(bad));
  }
  assert.throws(() => openInvite("onea2o://pair?invalid"));
});
async function connected(key = randomKey()) {
  const pc = createSession("pc", key);
  const phone = createSession("phone", key);
  await phone.receive(await pc.hello());
  await pc.receive(await phone.hello());
  return { pc, phone };
}
test("both ends must prove a fresh session, including across a reconnect", async () => {
  const key = randomKey();
  const { pc, phone } = await connected(key);
  const packet = await phone.send({ type: "send", text: "private prompt" });
  assert.equal(packet.includes("private prompt"), false);
  assert.deepEqual(await pc.receive(packet), {
    type: "send",
    text: "private prompt",
  });
  await assert.rejects(pc.receive(packet));
  await assert.rejects(phone.receive(packet));
  const fresh = await connected(key);
  await assert.rejects(fresh.pc.receive(packet));
  const other = await connected();
  await assert.rejects(other.pc.receive(packet));
});
test("reject packets that were reordered, altered, held or reflected by the relay", async () => {
  let now = Date.now();
  const key = randomKey();
  const pc = createSession("pc", key, () => now);
  const phone = createSession("phone", key, () => now - 3_600_000);
  await assert.rejects(phone.send({}));
  const hi = await pc.hello();
  await assert.rejects(pc.receive(hi));
  await phone.receive(hi);
  await pc.receive(await phone.hello());
  await assert.rejects(phone.receive(hi));
  const first = await phone.send({ type: "send" });
  const second = await phone.send({ type: "send" });
  await assert.rejects(pc.receive(second));
  await assert.rejects(pc.receive(`${first.slice(0, -7)}AAAAAAA`));
  now += 120_000;
  await assert.rejects(pc.receive(first));
});
