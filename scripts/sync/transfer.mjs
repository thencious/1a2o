import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { atomicWrite } from "../../apps/web/utils/storage/files.mjs";
import { unpackCloudState } from "../../apps/web/utils/todo/cloud-sync-core.mjs";

export const workspaces = ["tasks", "notes"];
const hash = (value) => createHash("sha256").update(value).digest("hex");
const validRev = (rev) => typeof rev === "string" && /^[\w-]{1,128}$/.test(rev);

export function syncEndpoint(config, fetchImpl = fetch) {
  const origin = new URL(config.url);
  if (
    origin.origin !== config.url ||
    origin.protocol !== "https:" ||
    !config.namespace ||
    !config.token ||
    !/^[a-f0-9]{64}$/.test(config.key)
  )
    throw Error("Invalid private sync settings.");
  const key = Buffer.from(config.key, "hex");
  const doc = (name) => `/v1/documents/${hash(`${config.namespace}:${name}`)}`;
  async function query(path, body, allowMissing = false) {
    const response = await fetchImpl(origin.origin + path, {
      method: body ? "PUT" : "GET",
      headers: {
        ...(path !== "/health"
          ? { Authorization: `Bearer ${config.token}` }
          : {}),
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    if (allowMissing && response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw Error(`Private sync request returned HTTP ${response.status}.`);
    }
    return response.json();
  }
  function verify(value, rev) {
    if (!validRev(rev) || !value?.payload || value.rev !== rev)
      throw Error("Invalid revision in the private backup.");
    const snapshot = unpackCloudState(value.payload, key);
    if (snapshot?.revision !== rev || !Array.isArray(snapshot.tasks))
      throw Error("Backup content does not match the requested revision.");
    return value;
  }
  return {
    health: () => query("/health"),
    verify,
    async head(name) {
      const value = await query(doc(name), null, true);
      return value ? verify(value, value.rev) : null;
    },
    async history(name) {
      const { versions } = await query(`${doc(name)}/history`);
      if (
        !Array.isArray(versions) ||
        versions.some(
          (v) =>
            !validRev(v.rev) ||
            !Number.isSafeInteger(v.at) ||
            !(v.parent === null || validRev(v.parent)),
        )
      )
        throw Error("Invalid revision history.");
      return versions.sort((a, b) => a.at - b.at);
    },
    async read(name, rev) {
      const value = await query(
        `${doc(name)}?revision=${encodeURIComponent(rev)}`,
      );
      return verify(value, rev);
    },
    async put(name, entry, parent) {
      const result = await query(doc(name), {
        rev: entry.rev,
        parent,
        payload: entry.payload,
        restore: { parent: entry.parent, at: entry.at },
      });
      if (result.rev !== entry.rev)
        throw Error(
          "The destination did not acknowledge the expected revision.",
        );
    },
  };
}

async function pool(items, processItem) {
  const remaining = items.entries();
  const results = [];
  const runs = await Promise.allSettled(
    Array.from({ length: 4 }, async () => {
      for (const [index, item] of remaining)
        results[index] = await processItem(item);
    }),
  );
  const failed = runs.find((x) => x.status === "rejected");
  if (failed) throw failed.reason;
  return results;
}

// Keep the service's original ciphertext on disk. A partial transfer can
// restart after verifying cached entries, even if the browser login expired.
export async function archive(endpoint, name, directory) {
  const [head, versions] = await Promise.all([
    endpoint.head(name),
    endpoint.history(name),
  ]);
  if (!head || !versions.length || head.rev !== versions.at(-1).rev)
    throw Error(
      "Source history is empty or changed during export. Retry before switching.",
    );
  const entries = await pool(versions, async (meta) => {
    const file = resolve(directory, name, `${hash(meta.rev)}.json`);
    let value;
    try {
      value = endpoint.verify(
        JSON.parse(await readFile(file, "utf8")),
        meta.rev,
      );
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      value =
        meta.rev === head.rev ? head : await endpoint.read(name, meta.rev);
      await atomicWrite(
        file,
        JSON.stringify({ ...meta, payload: value.payload }),
      );
    }
    return { ...meta, payload: value.payload };
  });
  if (entries.at(-1).payload !== head.payload)
    throw Error("Conflicting head content. The source was left in place.");
  return entries;
}

export async function copyHistory(endpoint, name, entries) {
  const [head, versions] = await Promise.all([
    endpoint.head(name),
    endpoint.history(name),
  ]);
  const latest = head ? entries.findIndex((x) => x.rev === head.rev) : -1;
  if (head && (latest < 0 || head.payload !== entries[latest].payload))
    throw Error(
      "The destination has independent changes. Nothing was overwritten.",
    );
  const known = new Map(versions.map((v) => [v.rev, v]));
  for (const entry of entries.slice(0, latest + 1)) {
    const previous = known.get(entry.rev);
    if (
      !previous ||
      previous.parent !== entry.parent ||
      previous.at !== entry.at
    )
      throw Error("The destination history differs from the source.");
  }
  let current = head?.rev ?? null;
  for (const entry of entries.slice(latest + 1)) {
    await endpoint.put(name, entry, current);
    current = entry.rev;
  }
  const copied = await endpoint.history(name);
  const byRevision = new Map(copied.map((v) => [v.rev, v]));
  await pool(entries, async (entry) => {
    const record = byRevision.get(entry.rev);
    if (!record || record.at !== entry.at || record.parent !== entry.parent)
      throw Error("Missing or mismatched remote history.");
    const saved = await endpoint.read(name, entry.rev);
    if (saved.payload !== entry.payload)
      throw Error(
        "Destination verification failed. The original was left in place.",
      );
  });
  if ((await endpoint.head(name))?.rev !== current)
    throw Error("Destination changed while verifying history.");
  return current;
}
