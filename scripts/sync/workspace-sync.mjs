import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { safetyInterval } from "../../apps/web/public/open-todo-zero/sync-events.mjs";
import {
  consolidateRecoveryCopies,
  mergeWorkspaceItems,
} from "../../apps/web/public/open-todo-zero/workspace-data.mjs";
import {
  atomicWrite,
  fileRevision,
  withFileLock,
} from "../../apps/web/utils/storage/files.mjs";
import {
  packCloudState,
  seal,
  unpackCloudState,
  unseal,
} from "../../apps/web/utils/todo/cloud-sync-core.mjs";

const retryInterval = 15_000;
const notModified = Symbol("not modified");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function validate(snapshot) {
  if (
    !snapshot ||
    typeof snapshot.revision !== "string" ||
    !Array.isArray(snapshot.tasks) ||
    snapshot.tasks.some((item) => typeof item?.id !== "string")
  ) {
    throw Error(
      "Invalid workspace snapshot. Sync paused to protect local copies.",
    );
  }
  return snapshot;
}

export function workspaceHistory(data, ownerId) {
  return resolve(data, "todo/history", hash(ownerId));
}

export function createWorkspaceSync({
  workspace,
  data,
  hostKey,
  config,
  fetchImpl = fetch,
  now = Date.now,
}) {
  if (workspace !== "tasks" && workspace !== "notes")
    throw Error("Unknown workspace");
  const localFile = resolve(
    data,
    "todo",
    `${hash(config.ownerId) + (workspace === "notes" ? "-notes" : "")}.json`,
  );
  const document = hash(`${config.namespace}:${workspace}`);
  const metaFile = resolve(data, "sync", `${document}.enc`);
  const cloudKey = Buffer.from(config.key, "hex");
  const url = `${config.url}/v1/documents/${document}`;
  let lastFile,
    latestRevision,
    pendingEvent,
    nextCheck = 0;

  async function request(init, known) {
    const response = await fetchImpl(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
        ...(known ? { "If-None-Match": `"${known}"` } : {}),
      },
    });
    if (!init && known && response.status === 304) return notModified;
    if (!init && response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 409)
        throw Error("Cloud revision changed. Reconciliation will retry.");
      throw Error(
        "Cloud sync temporarily unavailable (" +
          response.status +
          "). Local copies are safe.",
      );
    }
    const body = await response.json();
    if (!body || typeof body.rev !== "string")
      throw Error("Invalid cloud response. Local copies are unchanged.");
    return body;
  }

  async function read(file) {
    try {
      return JSON.parse(unseal(await readFile(file, "utf8"), hostKey, "v1:"));
    } catch (error) {
      if (error.code === "ENOENT") return undefined;
      throw error;
    }
  }
  const write = (file, value) =>
    atomicWrite(file, seal(JSON.stringify(value), hostKey, "v1:"));

  // Read local edits under the same lock as the editor. The network never holds it.
  async function reconcile(remote, meta) {
    const local = await read(localFile);
    if (local === undefined && !remote) return null;
    const source = local === undefined ? remote : validate(local);
    const normalized = consolidateRecoveryCopies(source.tasks);
    const changed = !same(source.tasks, normalized);
    let candidate = changed
      ? { tasks: normalized, revision: randomUUID() }
      : source;
    if (
      remote &&
      candidate.revision !== remote.revision &&
      remote.revision !== meta?.revision
    ) {
      const tasks = mergeWorkspaceItems(
        meta?.baseline.tasks ?? [],
        candidate.tasks,
        remote.tasks,
      );
      // Avoid manufacturing another revision when one snapshot already has the full merge.
      if (same(tasks, remote.tasks)) candidate = remote;
      else if (!same(tasks, candidate.tasks))
        candidate = { tasks, revision: randomUUID() };
    }
    if (candidate !== local) {
      if (local) {
        const path = resolve(
          workspaceHistory(data, config.ownerId),
          workspace +
            "-" +
            now() +
            "-" +
            encodeURIComponent(local.revision) +
            ".json",
        );
        await write(path, local);
      }
      await write(localFile, candidate);
    }
    lastFile = await fileRevision(localFile);
    return candidate;
  }

  async function tick() {
    const marker = await fileRevision(localFile);
    if (pendingEvent?.rev && pendingEvent.rev === latestRevision)
      pendingEvent = undefined;
    if (!pendingEvent && marker === lastFile && now() < nextCheck) return;
    // Consume only the hint that started this pull. A later hint can arrive
    // during the GET, reconciliation or PUT and must wake the next pass.
    pendingEvent = undefined;
    lastFile = marker;
    nextCheck = now() + retryInterval;
    const meta = await read(metaFile);
    if (
      meta !== undefined &&
      (!meta || validate(meta.baseline).revision !== meta.revision)
    ) {
      throw Error("Invalid sync baseline. Local copies are unchanged.");
    }
    const response = await request(undefined, config.events && meta?.revision);
    const remote =
      response === null
        ? null
        : response === notModified
          ? meta.baseline
          : validate(unpackCloudState(response.payload, cloudKey));
    if (
      response &&
      response !== notModified &&
      remote?.revision !== response.rev
    )
      throw Error(
        "Cloud backup validation failed. Local copies are unchanged.",
      );
    const candidate = await withFileLock(localFile, () =>
      reconcile(remote, meta),
    );
    if (candidate && candidate.revision !== remote?.revision) {
      const ack = await request({
        method: "PUT",
        body: JSON.stringify({
          rev: candidate.revision,
          parent: remote?.revision ?? null,
          payload: packCloudState(candidate, cloudKey),
        }),
      });
      if (ack.rev !== candidate.revision)
        throw Error("Cloud upload could not be confirmed.");
    }
    if (candidate && candidate.revision !== meta?.revision) {
      await write(metaFile, {
        revision: candidate.revision,
        baseline: candidate,
      });
    }
    const at = now();
    latestRevision = candidate?.revision;
    nextCheck = at + (config.events ? safetyInterval : retryInterval);
    return {
      syncedAt: at,
      checkedAt: at,
      revision: candidate?.revision ?? null,
      pending: (await fileRevision(localFile)) !== lastFile,
      error: null,
    };
  }
  tick.document = document;
  tick.filename = localFile;
  tick.notify = (event) => {
    if (event && (event.doc !== document || event.rev === latestRevision))
      return false;
    pendingEvent = event || {};
    return true;
  };
  return tick;
}
