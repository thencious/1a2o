import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import {
  atomicWrite,
  fileRevision,
} from "../../apps/web/utils/storage/files.mjs";
import {
  packCloudState,
  seal,
  unpackCloudState,
  unseal,
} from "../../apps/web/utils/todo/cloud-sync-core.mjs";
import { createWorkspaceSync } from "./workspace-sync.mjs";

async function setup(t, options = {}) {
  const data = await mkdtemp(resolve(tmpdir(), "1a2o-local-sync-"));
  t.after(() => rm(data, { recursive: true, force: true }));
  const hostKey = randomBytes(32),
    cloudKey = randomBytes(32);
  const config = {
    ownerId: "fixture",
    namespace: "test",
    url: "https://example.invalid",
    key: cloudKey.toString("hex"),
    token: "test",
    ...options,
  };
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  const file = resolve(data, "todo", `${hash(config.ownerId)}-notes.json`);
  const meta = resolve(data, "sync", `${hash("test:notes")}.enc`);
  const fixture = {
    file,
    meta,
    clock: 1000,
    calls: [],
    cloud: null,
    write: (state) =>
      atomicWrite(file, seal(JSON.stringify(state), hostKey, "v1:")),
    read: async (path) =>
      JSON.parse(unseal(await readFile(path, "utf8"), hostKey, "v1:")),
  };
  fixture.tick = createWorkspaceSync({
    workspace: "notes",
    data,
    hostKey,
    config,
    now: () => fixture.clock,
    fetchImpl: async (url, init) => {
      assert.equal(url, `${config.url}/v1/documents/${hash("test:notes")}`);
      assert.equal(init.redirect, "error");
      fixture.calls.push(init.method ?? "GET");
      if (init.method === "PUT") {
        const body = JSON.parse(init.body);
        await fixture.beforePut?.();
        if (body.parent !== (fixture.cloud?.revision ?? null))
          return Response.json({}, { status: 409 });
        fixture.cloud = unpackCloudState(body.payload, cloudKey);
        return Response.json({ rev: body.rev });
      }
      if (fixture.fail) throw new Error("offline");
      if (
        fixture.cloud &&
        init.headers["If-None-Match"] === `"${fixture.cloud.revision}"`
      ) {
        fixture.notModified = (fixture.notModified ?? 0) + 1;
        return new Response(null, { status: 304 });
      }
      if (!fixture.cloud)
        return Response.json({ error: "missing" }, { status: 404 });
      return Response.json({
        rev: fixture.cloud.revision,
        payload: fixture.corrupt ?? packCloudState(fixture.cloud, cloudKey),
      });
    },
  });
  return fixture;
}

const snapshot = (revision, text = revision) => ({
  revision,
  tasks: [{ id: "local", title: text, updatedAt: 1 }],
});

test("an idle host checks both half-hour boundaries without downloading unchanged data", async (t) => {
  const f = await setup(t, { events: true });
  await f.write(snapshot("a"));
  await f.tick();
  for (let i = 1; i <= 3600; i++) {
    f.clock += 1000;
    await f.tick();
  }
  assert.deepEqual(f.calls, ["GET", "PUT", "GET", "GET"]);
  assert.equal(f.notModified, 2);
});

test("events wake only the affected workspace and never download our own revision again", async (t) => {
  const f = await setup(t, { events: true });
  await f.write(snapshot("a"));
  await f.tick();
  f.tick.notify({ doc: "wrong", rev: "b" });
  f.tick.notify({ doc: f.tick.document, rev: "a" });
  assert.equal(await f.tick(), undefined);
  f.cloud = snapshot("phone");
  f.tick.notify({ doc: f.tick.document, rev: "phone" });
  assert.equal((await f.tick()).revision, "phone");
  assert.deepEqual(await f.read(f.file), f.cloud);
  f.cloud = snapshot("while-asleep");
  f.tick.notify();
  assert.equal((await f.tick()).revision, "while-asleep");
  assert.deepEqual(f.calls, ["GET", "PUT", "GET", "GET"]);
});

test("a change notification arriving during an upload survives the acknowledgement", async (t) => {
  const f = await setup(t, { events: true });
  await f.write(snapshot("pc"));
  f.beforePut = () => f.tick.notify({ doc: f.tick.document, rev: "mobile" });
  await f.tick();
  f.cloud = snapshot("mobile");
  await f.tick();
  assert.equal((await f.read(f.file)).revision, "mobile");
});

test("a failed push-mode request retries quickly, without waiting half an hour", async (t) => {
  const f = await setup(t, { events: true });
  await f.write(snapshot("a"));
  f.fail = true;
  await assert.rejects(f.tick(), /offline/);
  f.fail = false;
  f.clock += 16_000;
  assert.equal((await f.tick()).revision, "a");
});

test("idle checks avoid repeated cloud pulls and snapshot rewrites, new edits bypass the interval", async (t) => {
  const f = await setup(t);
  await f.write(snapshot("a"));
  assert.equal((await f.tick()).revision, "a");
  const revision = await fileRevision(f.meta);
  for (let i = 0; i < 7; i++) {
    f.clock += 2000;
    assert.equal(await f.tick(), undefined);
  }
  assert.deepEqual(f.calls, ["GET", "PUT"]);
  f.clock += 2000;
  await f.tick();
  assert.equal(await fileRevision(f.meta), revision);
  await f.write(snapshot("b"));
  assert.equal((await f.tick()).revision, "b");
  assert.deepEqual(f.calls, ["GET", "PUT", "GET", "GET", "PUT"]);
  assert.deepEqual(f.cloud, snapshot("b"));
});

test("edits while an upload is in flight remain local and sync on the next tick", async (t) => {
  const f = await setup(t);
  await f.write(snapshot("first"));
  f.beforePut = () => f.write(snapshot("typed-during-send"));
  const result = await f.tick();
  assert.equal(result.pending, true);
  assert.equal((await f.read(f.meta)).revision, "first");
  f.beforePut = null;
  assert.equal((await f.tick()).pending, false);
  assert.deepEqual(f.cloud, snapshot("typed-during-send"));
});

test("invalid remote content never overwrites a local document or advances its baseline", async (t) => {
  const f = await setup(t);
  await f.write(snapshot("a"));
  await f.tick();
  await f.write(snapshot("b"));
  f.corrupt = "corrupted";
  await assert.rejects(f.tick());
  assert.deepEqual(await f.read(f.file), snapshot("b"));
  assert.equal((await f.read(f.meta)).revision, "a");
  assert.deepEqual(f.cloud, snapshot("a"));
});

test("network faults back off without delaying a new edit", async (t) => {
  const f = await setup(t);
  await f.write(snapshot("first"));
  f.fail = true;
  await assert.rejects(f.tick(), /offline/);
  f.clock += 2000;
  assert.equal(await f.tick(), undefined);
  f.fail = false;
  await f.write(snapshot("next"));
  assert.equal((await f.tick()).pending, false);
  assert.deepEqual(f.cloud, snapshot("next"));
});

test("simultaneous independent edits survive a cloud conflict and retry", async (t) => {
  const f = await setup(t);
  await f.write(snapshot("base"));
  await f.tick();
  await f.write(snapshot("local"));
  f.beforePut = () => {
    f.cloud = {
      revision: "other",
      tasks: [...snapshot("base").tasks, { id: "phone", title: "phone" }],
    };
  };
  await assert.rejects(f.tick(), /revision/i);
  assert.equal((await f.read(f.meta)).revision, "base");
  f.beforePut = null;
  f.clock += 16000;
  await f.tick();
  assert.deepEqual(f.cloud.tasks.map((item) => item.title).sort(), [
    "local",
    "phone",
  ]);
  assert.deepEqual(f.cloud, await f.read(f.file));
});

test("empty disk restores the remote snapshot without writing it back", async (t) => {
  const f = await setup(t);
  f.cloud = snapshot("phone");
  await f.tick();
  assert.deepEqual(await f.read(f.file), f.cloud);
  assert.deepEqual(f.calls, ["GET"]);
});
