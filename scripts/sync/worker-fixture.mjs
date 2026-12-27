import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const app = resolve(import.meta.dirname, "../../apps/sync-worker");
const require = createRequire(import.meta.url);
export async function startTestWorker(options = {}) {
  const { Miniflare, convertV4MiniflareOptions } = require(
    process.env.MINIFLARE_MODULE || "miniflare",
  );
  const secret = randomBytes(32).toString("hex");
  const args = {
    host: "127.0.0.1",
    ...options,
    workers: [
      {
        name: "workspace-test",
        modulesRoot: resolve(app, "src"),
        modules: ["worker.mjs", "index.mjs"].map((name) => ({
          type: "ESModule",
          path: resolve(app, "src", name),
        })),
        compatibilityDate: "2026-01-02",
        bindings: { SYNC_TOKEN: secret },
        durableObjects: {
          CHANGES: { className: "WorkspaceChanges", useSQLite: true },
        },
        d1Databases: { DB: "sync-fixture" },
      },
    ],
  };
  const instance = new Miniflare(
    convertV4MiniflareOptions ? convertV4MiniflareOptions(args) : args,
  );
  try {
    const url = await instance.ready;
    const db = await instance.getD1Database("DB", "workspace-test");
    await db.exec((await readFile(resolve(app, "schema.sql"), "utf8")).trim());
    const call = (path, opts = {}) => {
      const { body, token = secret, headers, ...init } = opts;
      return instance.dispatchFetch(new URL(path, url).href, {
        ...init,
        ...(body ? { body: JSON.stringify(body) } : {}),
        headers: { Authorization: `Bearer ${token}`, ...headers },
      });
    };
    return { url, db, call, secret, dispose: () => instance.dispose() };
  } catch (error) {
    await instance.dispose();
    throw error;
  }
}
