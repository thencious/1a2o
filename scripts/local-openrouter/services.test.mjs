import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, dirname } from "node:path";
import test from "node:test";
import { withServiceLock } from "./service-lock.mjs";
import { ensurePorts } from "./local-services.mjs";
import { localProxyEndpoint } from "./windows-proxy.mjs";
import {
  existingWorker,
  readServices,
  serviceProcess,
} from "./service-process.mjs";

function fixture(t) {
  const dir = mkdtempSync(resolve(tmpdir(), "1a2o-startup-"));
  t.after(() => {
    assert.equal(dirname(dir), resolve(tmpdir()));
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("startup probes in parallel, preserves running services and waits for required new servers", async () => {
  const servers = [
    { name: "already running", port: 10, required: true },
    { name: "first", port: 11, required: true },
    { name: "second", port: 12, required: true },
    { name: "optional", port: 13 },
  ];
  const checked = [];
  const started = [];
  const ready = [];
  const gate = Promise.withResolvers();
  const launch = ensurePorts(
    servers,
    (name) => started.push(name),
    (port) => {
      checked.push(port);
      return port === 10 ? gate.promise : Promise.resolve(false);
    },
    async (port) => ready.push(port),
  );
  assert.deepEqual(checked, [10, 11, 12, 13]);
  gate.resolve(true);
  await launch;
  assert.deepEqual(started, ["first", "second", "optional"]);
  assert.deepEqual(ready, [11, 12]);
});

test("startup propagates a missing service's readiness failure", async () => {
  await assert.rejects(
    ensurePorts(
      [{ name: "required", port: 11, required: true }],
      () => {},
      async () => false,
      async () => {
        throw new Error("unavailable");
      },
    ),
    /unavailable/,
  );
});

test("only the enabled local HTTPS proxy is inherited from Windows", () => {
  const on = "    ProxyEnable    REG_DWORD    0x1\r\n";
  const setting = "   ProxyServer    REG_SZ    ";
  assert.equal(
    localProxyEndpoint(
      `${on + setting}http=127.0.0.1:80;https=127.0.0.1:7890\r\n`,
    ),
    "http://127.0.0.1:7890",
  );
  assert.equal(
    localProxyEndpoint(`${on + setting}https://[::1]:1234`),
    "https://[::1]:1234",
  );
  for (const settings of [
    `${setting}localhost:8080`,
    `${on.replace("0x1", "0x0") + setting}localhost:8080`,
    `${on + setting}example.com:80`,
    `${on + setting}http=localhost:80;https=remote.invalid:80`,
    `${on + setting}example.com@localhost:80`,
    `${on + setting}localhost:99999`,
  ])
    assert.equal(localProxyEndpoint(settings), null);
});

test("a second build cannot replace an active lock and the owner releases it even after failure", async (t) => {
  const lock = resolve(fixture(t), "update.lock");
  await assert.rejects(
    withServiceLock(lock, async () => {
      const token = readFileSync(lock, "utf8");
      await assert.rejects(
        withServiceLock(lock, () => assert.fail(), { waitMs: 0 }),
        /already running/,
      );
      assert.equal(readFileSync(lock, "utf8"), token);
      throw new Error("build failed");
    }),
    /build failed/,
  );
  assert.equal(existsSync(lock), false);
});

test("a launch waits until another startup finishes and ignores a dead lock", async (t) => {
  const path = resolve(fixture(t), "startup.lock");
  writeFileSync(path, JSON.stringify({ at: 1, pid: 0 }));
  const events = [];
  let second;
  await withServiceLock(path, async () => {
    second = withServiceLock(path, async () => events.push("second"));
    events.push("first");
  });
  await second;
  assert.deepEqual(events, ["first", "second"]);
});

test("service records keep only the newest owner and reject unknown or invalid identities", async (t) => {
  const path = resolve(fixture(t), "state.json");
  writeFileSync(
    path,
    JSON.stringify({
      children: [
        { name: "web", pid: 2 },
        { name: "launcher", pid: 3 },
        { name: "web", pid: -1 },
      ],
    }),
  );
  const records = readServices(path);
  assert.equal(records.size, 1);
  assert.equal(records.get("web").pid, -1);
  assert.equal(await serviceProcess(records.get("web")), false);
  assert.equal(
    await serviceProcess({
      name: "unrelated",
      pid: process.pid,
      started: new Date().toISOString(),
    }),
    false,
  );
});

test("web-only changes leave the worker and queue lease intact", async (t) => {
  const data = fixture(t);
  const worker = { name: "mail-jobs", status: "status.json" };
  const entry = {
    name: worker.name,
    pid: 123,
    started: "2026-01-01T00:00:00Z",
    workerHash: "stable",
  };
  const decisions = [];
  const control = async (service, { stop }) => {
    decisions.push(stop);
    return service.pid === 123;
  };
  const inputs = { hash: "stable", latest: Date.now() };
  assert.deepEqual(
    await existingWorker(data, worker, entry, inputs, control),
    entry,
  );
  // A heartbeat may replace the launcher's initial start timestamp.
  writeFileSync(
    resolve(data, worker.status),
    JSON.stringify({ pid: 123, startedAt: entry.started }),
  );
  assert.deepEqual(
    await existingWorker(data, worker, entry, inputs, control),
    entry,
  );
  assert.equal(
    await existingWorker(
      data,
      worker,
      entry,
      { ...inputs, hash: "updated" },
      control,
    ),
    null,
  );
  // A normal launch doesn't force a restart.
  assert.deepEqual(
    await existingWorker(data, worker, entry, null, control),
    entry,
  );
  assert.deepEqual(decisions, [false, false, true, false]);
});

test("the workspace sync lock supplies an ownership timestamp when the launcher record is missing", async (t) => {
  const data = fixture(t);
  const worker = { name: "workspace-sync", status: "worker.lock" };
  const at = Date.now();
  writeFileSync(
    resolve(data, worker.status),
    JSON.stringify({ pid: 123, at, token: "current" }),
  );
  const entries = [];
  const control = async (record, { stop }) => {
    entries.push({ record, stop });
    return true;
  };
  const inputs = { hash: "new", latest: at + 100 };
  assert.equal(await existingWorker(data, worker, null, inputs, control), null);
  assert.deepEqual(entries, [
    {
      record: {
        name: worker.name,
        pid: 123,
        started: new Date(at).toISOString(),
      },
      stop: true,
    },
  ]);
});
