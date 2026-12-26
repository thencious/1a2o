import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:net";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  validateReleaseDirectory,
  switchRelease,
  availableProbePort,
  writeReleaseFile,
  renameReleaseEntry,
  writeReleaseStatus,
} from "./release-policy.mjs";

test("release paths cannot escape the owned build directory", () => {
  for (const value of [
    "../outside",
    ".next-releases/../outside",
    "C:/outside",
    ".next-candidate",
    null,
  ])
    assert.throws(() => validateReleaseDirectory(value));
  assert.equal(validateReleaseDirectory(".next"), ".next");
  assert.equal(
    validateReleaseDirectory(".next-releases/release-123"),
    ".next-releases/release-123",
  );
});
test("an invalid candidate never stops the working app", async () => {
  const calls = [];
  await assert.rejects(
    switchRelease({
      previous: ".next",
      candidate: ".next-releases/new",
      checkCandidate: async () => {
        throw new Error("Incomplete build");
      },
      stopWeb: async () => calls.push("stop"),
    }),
    /Incomplete/,
  );
  assert.deepEqual(calls, []);
});
test("a healthy candidate is checked before the live app is switched", async () => {
  const calls = [];
  await switchRelease({
    previous: ".next",
    candidate: ".next-releases/new",
    checkCandidate: async () => calls.push("check"),
    stopWeb: async () => calls.push("stop"),
    writeActive: async (value) => calls.push(value),
    installAssets: async () => calls.push("assets"),
    startWeb: async () => calls.push("start"),
  });
  assert.deepEqual(calls, [
    "check",
    "stop",
    ".next-releases/new",
    "assets",
    "start",
  ]);
});
test("failed startup restores the previous release and its service worker", async () => {
  const calls = [];
  let starts = 0;
  await assert.rejects(
    switchRelease({
      previous: ".next",
      candidate: ".next-releases/new",
      checkCandidate: async () => {},
      stopWeb: async () => calls.push("stop"),
      writeActive: async (value) => calls.push(value),
      installAssets: async () => calls.push("new assets"),
      restoreAssets: async () => calls.push("restore assets"),
      startWeb: async () => {
        calls.push("start");
        if (!starts++) throw new Error("Candidate failed");
      },
    }),
    /Candidate failed/,
  );
  assert.deepEqual(calls, [
    "stop",
    ".next-releases/new",
    "new assets",
    "start",
    "stop",
    ".next",
    "restore assets",
    "start",
  ]);
});

test("a release probe chooses a free port without stopping an existing local service", async () => {
  const service = createServer();
  await new Promise((resolve) => service.listen(0, "127.0.0.1", resolve));
  try {
    const port = await availableProbePort();
    assert.notEqual(port, service.address().port);
    assert(service.listening);
    assert(port > 0 && port < 65_536);
  } finally {
    await new Promise((resolve) => service.close(resolve));
  }
});

test("a transient Windows sharing violation cannot leave a healthy app stuck installing", () => {
  const folder = mkdtempSync(join(tmpdir(), "1a2o-update-"));
  const target = join(folder, "status.json");
  try {
    writeReleaseFile(target, "switching");
    let attempts = 0;
    writeReleaseFile(target, "ready", (source, file) => {
      assert.equal(readFileSync(file, "utf8"), "switching");
      if (++attempts < 3)
        throw Object.assign(new Error("file is open"), { code: "EPERM" });
      renameSync(source, file);
    });
    assert.equal(attempts, 3);
    assert.equal(readFileSync(target, "utf8"), "ready");
    assert.throws(
      () =>
        writeReleaseFile(target, "error", () => {
          throw Object.assign(new Error("unrecoverable"), { code: "ENOENT" });
        }),
      /unrecoverable/,
    );
    assert.equal(readFileSync(target, "utf8"), "ready");
    assert.deepEqual(readdirSync(folder), ["status.json"]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("final status survives a Windows sharing lock longer than a progress update", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "1a2o-release-"));
  const file = join(folder, "update-status.json");
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeReleaseStatus(file, { phase: "switching" });
  let attempts = 0;
  writeReleaseStatus(file, { phase: "ready" }, (source, target) => {
    if (++attempts <= 9)
      throw Object.assign(new Error("temporarily locked"), { code: "EPERM" });
    renameSync(source, target);
  });
  assert.equal(attempts, 10);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).phase, "ready");
  const warning = t.mock.method(console, "warn", () => {});
  const fail = () => {
    throw Object.assign(new Error("missing file"), { code: "ENOENT" });
  };
  writeReleaseStatus(file, { phase: "ready" }, fail);
  assert.match(warning.mock.calls[0].arguments[0], /ready.*missing file/);
  assert.throws(
    () => writeReleaseStatus(file, { phase: "switching" }, fail),
    /missing file/,
  );
  assert.deepEqual(readdirSync(folder), ["update-status.json"]);
});

test("restores both files even if another service takes the port during rollback", async () => {
  const events = [];
  let stopped = false;
  await assert.rejects(
    switchRelease({
      previous: ".next-releases/old",
      candidate: ".next-releases/new",
      checkCandidate: async () => {},
      stopWeb: async () => {
        if (stopped) throw new Error("Unknown process");
        stopped = true;
      },
      writeActive: async (name) => events.push(name),
      installAssets: async () => events.push("new worker"),
      restoreAssets: async () => events.push("old worker"),
      startWeb: async (name) => {
        events.push(`try ${name}`);
        throw new Error("In use");
      },
    }),
    AggregateError,
  );
  assert.deepEqual(events, [
    ".next-releases/new",
    "new worker",
    "try .next-releases/new",
    ".next-releases/old",
    "old worker",
  ]);
});

test("a temporarily locked server directory can still be packaged", (t) => {
  const root = mkdtempSync(join(tmpdir(), "1a2o-stage-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "server");
  const target = join(root, "packaged");
  mkdirSync(source);
  writeReleaseFile(join(source, "entry"), "ok");
  let attempts = 0;
  renameReleaseEntry(source, target, (from, to) => {
    if (++attempts < 3)
      throw Object.assign(new Error("in use"), { code: "EPERM" });
    renameSync(from, to);
  });
  assert.equal(attempts, 3);
  assert.equal(readFileSync(join(target, "entry"), "utf8"), "ok");
  assert.deepEqual(readdirSync(root), ["packaged"]);
});
