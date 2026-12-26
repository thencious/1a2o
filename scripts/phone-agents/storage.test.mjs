import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, readFile, unlink, rmdir } from "node:fs/promises";
import { randomKey } from "../../apps/web/utils/agents/phone/protocol.mjs";
import { issueInstallation, validate, vault } from "./storage.mjs";

test("one operator can issue independent PC and phone grants without sharing its signing key", () => {
  const secret = randomKey();
  const url = "wss://relay.example";
  const first = issueInstallation(url, secret);
  const next = issueInstallation(url, secret);
  assert.deepEqual(validate(first), first);
  assert.ok(!JSON.stringify(first).includes(secret));
  assert.notEqual(first.tenant, next.tenant);
  assert.notEqual(first.signature, next.signature);
  assert.notEqual(first.grant, next.grant);
  assert.notEqual(first.signature, first.grant);
  assert.throws(() => validate({ ...first, url: "ws://relay.example" }));
  assert.throws(() => validate({ ...first, signature: "" }));
  assert.throws(() => validate({ ...first, tenant: "unassigned" }));
});

test("a restarted PC can restore devices while another installation cannot read their secrets", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "phone-agents-test-"));
  const file = join(root, "devices.enc");
  t.after(async () => {
    await unlink(file).catch(() => {});
    await rmdir(root);
  });
  const env = {
    EMAIL_ENCRYPT_SECRET: randomKey(),
    EMAIL_ENCRYPT_SALT: randomKey(),
  };
  const phone = { name: "Sample device", key: randomKey(), token: randomKey() };
  const first = vault(env, root);
  assert.deepEqual(await first.read("devices", []), []);
  await first.save("devices", [phone]);
  const encrypted = await readFile(file, "utf8");
  for (const value of Object.values(phone))
    assert.ok(!encrypted.includes(value));
  const restarted = vault(env, root);
  assert.deepEqual(await restarted.read("devices"), [phone]);
  const other = vault({ ...env, EMAIL_ENCRYPT_SECRET: randomKey() }, root);
  await assert.rejects(other.read("devices", []));
  await restarted.save("devices", []);
  assert.deepEqual(await first.read("devices"), []);
});
