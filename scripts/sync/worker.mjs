import { watch } from "node:fs";
import { mkdir, readdir, unlink } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { watchRevisions } from "../../apps/web/public/open-todo-zero/sync-events.mjs";
import {
  atomicWrite,
  readJson,
  readText,
  withLockFile,
} from "../../apps/web/utils/storage/files.mjs";
import {
  localKey,
  unseal,
} from "../../apps/web/utils/todo/cloud-sync-core.mjs";
import { connectChanges } from "./channel.mjs";
import { createWorkspaceSync, workspaceHistory } from "./workspace-sync.mjs";

const rootOption = process.argv.indexOf("--root");
const root = resolve(
  rootOption >= 0
    ? process.argv[rootOption + 1]
    : resolve(import.meta.dirname, "../.."),
);
try {
  process.loadEnvFile(resolve(root, "apps/web/.env.local"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const data = resolve(root, ".context");
const directory = resolve(data, "sync");
const once = process.argv.includes("--once");
const hostKey = localKey();
const configPath = resolve(directory, "config.enc");
async function run() {
  const settings = await readText(configPath);
  const config = JSON.parse(unseal(settings, hostKey, "v1:"));
  if (
    !config.url?.startsWith("https://") ||
    !config.ownerId ||
    !config.namespace ||
    !config.token ||
    !/^[a-f0-9]{64}$/.test(config.key)
  ) {
    throw Error("Private cloud sync is not configured.");
  }

  return followWorkspace(settings, config);
}
const statusFile = resolve(directory, "status.json");
const workspaces = ["tasks", "notes"];
let stopping = false;
let wake = () => {};
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    stopping = true;
    wake();
  });

async function followWorkspace(settings, config) {
  const status = await readJson(statusFile, { workspaces: {} });
  const subscriptions = new Map();
  const jobs = workspaces.map((workspace) => {
    const sync = createWorkspaceSync({ workspace, data, hostKey, config });
    subscriptions.set(basename(sync.filename), sync);
    return async () => {
      try {
        const result = await sync();
        if (!result) return false;
        status.workspaces[workspace] = result;
      } catch (error) {
        status.workspaces[workspace] = {
          ...status.workspaces[workspace],
          checkedAt: Date.now(),
          pending: true,
          error: error.message,
        };
      }
      return true;
    };
  });
  // Watch the directory because every editor saves via atomic replacement.
  // A wake during a network write must survive until the next pass.
  let queued = false;
  let timer;
  let resume;
  wake = () => {
    queued = true;
    resume?.();
  };
  const notify = (event) => {
    for (const sync of subscriptions.values()) if (sync.notify(event)) wake();
  };
  let watcher, socket;
  let online = false;
  if (!once && config.events) {
    const folder = resolve(data, "todo");
    await mkdir(folder, { recursive: true });
    try {
      watcher = watch(folder, (_event, filename) => {
        if (!filename || subscriptions.has(filename)) wake();
      });
      watcher.on("error", () => {
        watcher?.close();
        watcher = undefined;
        wake();
      });
    } catch {
      /* A local file check covers unavailable filesystem watchers. */
    }
    let connected;
    const start = new Promise((resolve) => {
      connected = resolve;
    });
    socket = watchRevisions({
      connect: () => connectChanges(config),
      ready: () => {
        online = true;
        connected();
        notify();
      },
      change: notify,
      offline: () => {
        online = false;
        connected();
        wake();
      },
    });
    // Subscribe first so a write cannot fall between the initial pull and registration.
    await Promise.race([start, delay(1500, null, { ref: false })]);
  }
  let lastPass = Date.now();
  try {
    do {
      queued = false;
      // Adopt an atomic configuration swap at a clean boundary between sync passes.
      if (!once && (await readText(configPath)) !== settings) return true;
      if (Date.now() - lastPass > 60_000 && socket) {
        notify();
        socket.reconnect();
      }
      lastPass = Date.now();
      const changes = await Promise.all(jobs.map((job) => job()));
      if (Date.now() - (status.prunedAt || 0) > 60_000) {
        try {
          await pruneLocalHistory(config.ownerId);
          status.prunedAt = Date.now();
        } catch (error) {
          console.warn("Workspace history cleanup deferred", error.code);
        }
      }
      if (changes.some(Boolean)) status.at = Date.now();
      if (
        changes.some(Boolean) ||
        status.connected !== online ||
        Date.now() - (status.heartbeatAt || 0) >= 15_000
      ) {
        status.heartbeatAt = Date.now();
        status.connected = online;
        status.events = !!config.events;
        await atomicWrite(statusFile, JSON.stringify(status));
      }
      if (once || stopping) break;
      if (!queued)
        await new Promise((resolve) => {
          resume = resolve;
          timer = setTimeout(resolve, watcher ? 15_000 : 2000);
        });
      resume = undefined;
      clearTimeout(timer);
    } while (!stopping);
  } finally {
    watcher?.close();
    socket?.close();
    clearTimeout(timer);
  }
}

const busyMessage = "A workspace sync worker is already running.";
try {
  await withLockFile(
    resolve(directory, "worker.lock"),
    async () => {
      while (!stopping && (await run())) {
        /* configuration changed */
      }
    },
    {
      waitMs: 0,
      busyMessage,
    },
  );
} catch (error) {
  if (once || error.message !== busyMessage) throw error;
}

async function pruneLocalHistory(ownerId) {
  const folder = workspaceHistory(data, ownerId);
  let files;
  try {
    files = await readdir(folder);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  for (const workspace of workspaces) {
    const records = files
      .flatMap((name) => {
        const match = name.match(new RegExp(`^${workspace}-([0-9]+)-`));
        return match ? [{ name, at: Number(match[1]) }] : [];
      })
      .sort((a, b) => b.at - a.at);
    const keep = new Set(records.slice(0, 100).map((record) => record.name)),
      days = new Set();
    for (const record of records) {
      if (record.at < Date.now() - 30 * 86_400_000) continue;
      const day = new Date(record.at).toISOString().slice(0, 10);
      if (!days.has(day)) {
        days.add(day);
        keep.add(record.name);
      }
    }
    for (const record of records)
      if (!keep.has(record.name))
        await unlink(resolve(folder, record.name)).catch(() => {});
  }
}
