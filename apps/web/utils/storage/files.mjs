import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// A file can be reached through multiple Next bundles in one process.
// Share only the pending writes. A rejected save never blocks the next one.
globalThis.workspaceWrites ??= new Map();
const writes = globalThis.workspaceWrites;

export async function runInSequence(file, work) {
  const previous = writes.get(file) ?? Promise.resolve();
  const pending = previous.catch(() => undefined).then(() => work());
  writes.set(file, pending);
  try {
    return await pending;
  } finally {
    if (writes.get(file) === pending) writes.delete(file);
  }
}

// Windows can briefly deny access to a pathname while another process closes
// a deleted lock or a reader releases a snapshot. Never replay a user's edit.
async function fileAccess(operation) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (
        process.platform !== "win32" ||
        !["EPERM", "EBUSY", "EACCES"].includes(error.code) ||
        attempt >= 5
      )
        throw error;
      await delay(10 * 2 ** attempt);
    }
  }
}

export function readText(file) {
  return fileAccess(() => readFile(file, "utf8"));
}

/** An atomic replacement is visible even when size and timestamps match. */
export async function fileRevision(file) {
  try {
    const { ino, size, mtimeNs, ctimeNs } = await fileAccess(() =>
      stat(file, { bigint: true }),
    );
    return [file, ino, size, mtimeNs, ctimeNs].join(":");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

// Shared by Next, native launchers, and the standalone workspace sync worker.
// Never truncate the live file. Rename only after the full replacement is written.
export async function atomicWrite(file, value) {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, value, { mode: 0o600, flag: "wx" });
    await fileAccess(() => rename(temporary, file));
  } catch (error) {
    if (error.code !== "EEXIST") await unlink(temporary).catch(() => {});
    throw error;
  }
}

export async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await readText(file));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

async function lockOwner(path) {
  try {
    const value = JSON.parse(await readText(path));
    if (value && typeof value === "object") return value;
    throw new SyntaxError("Unreadable lock");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    // A second instance can open the lock before its exclusive create finishes.
    if (!(error instanceof SyntaxError)) throw error;
    const info = await fileAccess(() => stat(path)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    return info ? { at: info.mtimeMs } : null;
  }
}

function busy(lock) {
  if (!Number.isSafeInteger(lock.pid) || lock.pid <= 0)
    return Date.now() - (lock.at || 0) < 30_000;
  try {
    process.kill(lock.pid, 0);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}

export function withFileLock(file, operation) {
  return runInSequence(file, () => withLockFile(`${file}.lock`, operation));
}

export async function withLockFile(
  path,
  operation,
  {
    waitMs = 10_000,
    pollMs = 40,
    busyMessage = "Local sync is busy. This edit remains on the device.",
  } = {},
) {
  await mkdir(dirname(path), { recursive: true });
  const token = randomUUID();
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      await fileAccess(() =>
        writeFile(
          path,
          JSON.stringify({ pid: process.pid, at: Date.now(), token }),
          { mode: 0o600, flag: "wx" },
        ),
      );
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const current = await lockOwner(path);
      if (!current) continue;
      if (!busy(current)) {
        // Only a dead owner needs recovery. Serialize the check and removal:
        // two contenders must never both delete a lock and let one of them
        // accidentally remove the next live owner's file. Using the same
        // primitive also makes a crash during recovery recoverable.
        await withLockFile(
          `${path}.reclaim`,
          async () => {
            const owner = await lockOwner(path);
            if (owner && !busy(owner)) await fileAccess(() => unlink(path));
          },
          { waitMs: Math.max(0, deadline - Date.now()), pollMs, busyMessage },
        );
        continue;
      }
      if (Date.now() >= deadline) throw new Error(busyMessage);
      await delay(pollMs);
    }
  }
  try {
    return await operation();
  } finally {
    if ((await lockOwner(path))?.token === token)
      await fileAccess(() => unlink(path));
  }
}
