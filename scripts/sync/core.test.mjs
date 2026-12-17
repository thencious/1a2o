import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import {
  atomicWrite,
  withFileLock,
  withLockFile,
} from "../../apps/web/utils/storage/files.mjs";
import {
  seal,
  unseal,
  packCloudState,
  unpackCloudState,
} from "../../apps/web/utils/todo/cloud-sync-core.mjs";
import {
  mergeWorkspaceItems,
  consolidateRecoveryCopies,
} from "../../apps/web/public/open-todo-zero/workspace-data.mjs";
import { authorized } from "../../apps/sync-worker/src/index.mjs";
test("authenticated encryption rejects wrong keys and corrupted ciphertext", () => {
  const key = randomBytes(32),
    data = seal(JSON.stringify({ notes: "private" }), key);
  assert(!data.includes("private"));
  assert.equal(JSON.parse(unseal(data, key)).notes, "private");
  assert.throws(() => unseal(data, randomBytes(32)));
  assert.throws(() => unseal(`${data.slice(0, -2)}00`, key));
  assert(authorized(`Bearer ${"x".repeat(64)}`, "x".repeat(64)));
  assert(!authorized(`Bearer ${"y".repeat(64)}`, "x".repeat(64)));
  assert(!authorized("", undefined));
});
test("file locking serializes simultaneous local saves and cloud pulls", async () => {
  const dir = await mkdtemp(join(tmpdir(), "onea2o-sync-")),
    file = join(dir, "snapshot");
  try {
    await atomicWrite(file, "0");
    await Promise.all(
      Array.from({ length: 12 }, () =>
        withFileLock(file, async () => {
          const count = Number(await readFile(file, "utf8"));
          await new Promise((resolve) => setTimeout(resolve, 5));
          await atomicWrite(file, String(count + 1));
        }),
      ),
    );
    assert.equal(await readFile(file, "utf8"), "12");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("concurrent recovery never removes the next owner's live lock", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "onea2o-recovery-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "startup.lock");
  const dead = JSON.stringify({ at: 1, pid: 0 });
  await atomicWrite(path, dead);
  await atomicWrite(`${path}.reclaim`, dead);
  let active = 0,
    peak = 0;
  const runs = await Promise.allSettled(
    Array.from({ length: 10 }, () =>
      withLockFile(
        path,
        async () => {
          active++;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active--;
        },
        { pollMs: 5 },
      ),
    ),
  );
  for (const run of runs) if (run.status === "rejected") throw run.reason;
  assert.equal(peak, 1);
  assert.deepEqual(await readdir(dir), []);
});
test("independent workers can repeatedly replace one snapshot without losing writes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "onea2o-workers-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "snapshot");
  await atomicWrite(file, "0");
  const moduleUrl = new URL(
    "../../apps/web/utils/storage/files.mjs",
    import.meta.url,
  );
  const run = promisify(execFile);
  const writer = `
    import { setTimeout as delay } from "node:timers/promises";
    import { atomicWrite, readText, withFileLock } from ${JSON.stringify(moduleUrl.href)};
    const file = process.argv[1];
    for (let i = 0; i < 12; i++) {
      await withFileLock(file, async () => {
        const count = Number(await readText(file));
        await delay(2);
        await atomicWrite(file, String(count + 1));
      });
    }
  `;
  const workers = Array.from({ length: 4 }, () =>
    run(process.execPath, ["--input-type=module", "-e", writer, file], {
      windowsHide: true,
      timeout: 20_000,
    }),
  );
  for (const result of await Promise.allSettled(workers)) {
    if (result.status === "rejected") throw result.reason;
  }
  assert.equal(await readFile(file, "utf8"), "48");
  assert.deepEqual(await readdir(dir), ["snapshot"]);
});
test("merge keeps both simultaneous edits, merges independent fields and never resurrects deleted IDs", () => {
  const base = {
    id: "note",
    title: "Title",
    notes: "Original",
    createdAt: 1,
    updatedAt: 1,
  };
  const a = { ...base, notes: "Offline edit", updatedAt: 2 },
    b = { ...base, notes: "Another edit", updatedAt: 3 };
  const result = mergeWorkspaceItems([base], [a], [b]);
  assert.equal(result.find((x) => x.id === "note").notes, "Another edit");
  assert.equal(result.length, 1);
  assert(result[0].recoveredVersions.some((x) => x.notes === "Offline edit"));
  assert.deepEqual(
    mergeWorkspaceItems(
      [base],
      [{ ...base, title: "Title change" }],
      [{ ...base, notes: "Body change" }],
    ),
    [{ ...base, title: "Title change", notes: "Body change" }],
  );
  const deleted = mergeWorkspaceItems([base], [], [a]);
  assert(!deleted.some((x) => x.id === "note"));
  assert(deleted.some((x) => x.notes === "Offline edit"));
  assert.deepEqual(mergeWorkspaceItems([base], [], [base]), []);
});

test("snapshots compress before encryption and older uncompressed snapshots remain readable", () => {
  const key = randomBytes(32),
    data = {
      revision: "x",
      tasks: [
        {
          id: "note",
          notes: "Large repeating fictional note. ".repeat(100000),
        },
      ],
    };
  const payload = packCloudState(data, key);
  assert(payload.length < 100000);
  assert.deepEqual(unpackCloudState(payload, key), data);
  assert.deepEqual(
    unpackCloudState(seal(JSON.stringify(data), key), key),
    data,
  );
});

test("repeated merges retain unique versions without creating rows or nested histories", () => {
  const base = {
    id: "n",
    title: "Note",
    notes: "base",
    createdAt: 1,
    updatedAt: 1,
  };
  let local = { ...base, notes: "local", updatedAt: 2 };
  for (let n = 3; n < 25; n++) {
    const merged = mergeWorkspaceItems(
      [base],
      [local],
      [{ ...base, notes: `remote ${n}`, updatedAt: n }],
    );
    assert.equal(merged.length, 1);
    local = merged[0];
  }
  assert.equal(local.recoveredVersions.length, 22);
  assert(local.recoveredVersions.every((x) => !x.recoveredVersions));
  assert.deepEqual(mergeWorkspaceItems([local], [local], [local]), [local]);
});
test("legacy recovery rows are folded into their original with every unique text preserved", () => {
  const original = { id: "n", title: "Note", notes: "current", updatedAt: 9 };
  const older = {
    ...original,
    id: "r",
    recoveredFrom: "n",
    title: "Note (recovered edit)",
    notes: "older",
    updatedAt: 2,
  };
  const nested = {
    ...older,
    id: "r2",
    recoveredFrom: "r",
    title: "Note (recovered edit) (recovered edit)",
    notes: "oldest",
    updatedAt: 1,
  };
  const result = consolidateRecoveryCopies([
    original,
    older,
    nested,
    { ...older, id: "r3", updatedAt: 3 },
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].notes, "current");
  assert.deepEqual(
    new Set(result[0].recoveredVersions.map((x) => x.notes)),
    new Set(["older", "oldest"]),
  );
  assert.deepEqual(consolidateRecoveryCopies(result), result);
  assert.equal(consolidateRecoveryCopies([older]).length, 1);
});
