import { createHash } from "node:crypto";
import { setGlobalProxyFromEnv } from "node:http";
import { relative, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  atomicWrite,
  readJson,
  readText,
  withFileLock,
} from "../../apps/web/utils/storage/files.mjs";
import {
  localKey,
  seal,
  unpackCloudState,
  unseal,
} from "../../apps/web/utils/todo/cloud-sync-core.mjs";
import { applyWindowsProxy } from "../local-openrouter/windows-proxy.mjs";
import { verifyChanges } from "./channel.mjs";
import { provision } from "./provision.mjs";
import { archive, copyHistory, syncEndpoint, workspaces } from "./transfer.mjs";
import { createWorkspaceSync } from "./workspace-sync.mjs";

const encode = (value, key) => seal(JSON.stringify(value), key, "v1:");
const decode = (text, key) => JSON.parse(unseal(text, key, "v1:"));
const format = "1a2o-private-sync-recovery-v1";
const sha = (value) => createHash("sha256").update(value).digest("hex");

// Verify both ends immediately before switching. Slow network operations must
// complete before locking either local editor.
export async function verifiedHeads(source, destination, plan) {
  const snapshots = {};
  await Promise.all(
    workspaces.map(async (name) => {
      const [before, after] = await Promise.all([
        source.head(name),
        destination.head(name),
      ]);
      if (
        !before ||
        !after ||
        plan.verified?.[name] !== before.rev ||
        before.rev !== after.rev ||
        before.payload !== after.payload
      )
        throw Error(
          "A workspace changed during transfer. Run prepare again to copy the new revisions.",
        );
      snapshots[name] = before;
    }),
  );
  return snapshots;
}

export async function activateCopy({
  existing,
  directory,
  hostKey,
  original,
  target,
  heads,
}) {
  const config = resolve(existing, "config.enc");
  const wranglerFile = resolve(existing, "wrangler.json");
  const recovery = resolve(existing, "recovery.json");
  const source = decode(original, hostKey);
  if (
    !target.events ||
    target.url === source.url ||
    target.token === source.token ||
    ["ownerId", "key", "namespace"].some(
      (field) => !source[field] || source[field] !== target[field],
    )
  )
    throw Error("The destination is not a separate copy of this workspace.");
  const settings = await readJson(resolve(directory, "wrangler.json"));
  const main = resolve(directory, settings.main);
  settings.main = relative(existing, main).replaceAll("\\", "/");
  const previous = resolve(directory, "previous");
  const oldDeployment = await readText(wranglerFile);
  const oldRecovery = await readText(recovery);
  const nextRecovery = {
    ...target,
    format,
    instructions: "Keep this private. Store a secure copy away from the host.",
  };
  const files = workspaces.map(
    (workspace) =>
      createWorkspaceSync({
        workspace,
        data: resolve(existing, ".."),
        hostKey,
        config: source,
      }).filename,
  );
  const snapshots = workspaces.map((name) =>
    unpackCloudState(heads[name].payload, Buffer.from(source.key, "hex")),
  );
  const guard = (index) =>
    index === files.length
      ? commit()
      : withFileLock(files[index], () => guard(index + 1));
  async function commit() {
    if ((await readText(config)) !== original)
      throw Error(
        "The active configuration already changed. The transfer stopped.",
      );
    const status = await readJson(resolve(existing, "status.json"));
    for (const [i, workspace] of workspaces.entries()) {
      const state = status?.workspaces?.[workspace];
      const local = decode(await readText(files[i]), hostKey);
      const saved = snapshots[i];
      if (
        !state ||
        state.pending ||
        state.error ||
        state.revision !== saved.revision ||
        local.revision !== saved.revision ||
        JSON.stringify(local.tasks) !== JSON.stringify(saved.tasks)
      )
        throw Error(
          "The latest local edits are still syncing. Retry after the original service confirms them.",
        );
    }
    await atomicWrite(resolve(previous, "config.enc"), original);
    await atomicWrite(resolve(previous, "wrangler.json"), oldDeployment);
    await atomicWrite(
      resolve(previous, "recovery.enc"),
      seal(oldRecovery, hostKey, "v1:"),
    );
    try {
      await atomicWrite(wranglerFile, JSON.stringify(settings, null, 2));
      await atomicWrite(recovery, JSON.stringify(nextRecovery, null, 2));
      // The worker and connection API only read config.enc, so it commits last.
      await atomicWrite(config, encode(target, hostKey));
    } catch (error) {
      await atomicWrite(wranglerFile, oldDeployment);
      await atomicWrite(recovery, oldRecovery);
      throw error;
    }
  }
  await withFileLock(config, () => guard(0));
}

// A fresh workers.dev name can be registered before HTTPS reaches the edge.
// Only retry transport failures. Never accept an invalid service or certificate.
export async function waitForDeployment(endpoint, pause = delay) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await endpoint.health();
    } catch (error) {
      const code = error.cause?.code;
      if (
        attempt >= 23 ||
        (![
          "ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE",
          "ECONNRESET",
          "ENOTFOUND",
          "EAI_AGAIN",
          "UND_ERR_CONNECT_TIMEOUT",
        ].includes(code) &&
          error.name !== "TimeoutError" &&
          !/HTTP (404|502|503|504)\./.test(error.message))
      )
        throw error;
      await pause(Math.min(30000, 2000 * 2 ** attempt));
    }
  }
}

export async function move({
  existing,
  hostKey,
  env,
  step,
  checkSocket = verifyChanges,
  endpoint = syncEndpoint,
  create = provision,
}) {
  if (!["archive", "prepare", "activate"].includes(step))
    throw Error("Use archive, prepare or activate.");
  const original = await readText(resolve(existing, "config.enc"));
  const source = decode(original, hostKey);
  const before = endpoint(source);
  const directory = resolve(
    existing,
    "migration",
    sha(source.url).slice(0, 16),
  );
  const planPath = resolve(directory, "plan.enc");
  const load = async () => {
    try {
      return decode(await readText(planPath), hostKey);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return null;
    }
  };
  const save = (plan) => atomicWrite(planPath, encode(plan, hostKey));
  const plan =
    step === "prepare"
      ? await create({ existing, directory, env, load, save })
      : await load();
  if (
    step !== "archive" &&
    (!plan?.url ||
      plan.url === source.url ||
      plan.token === source.token ||
      !plan.account ||
      plan.account !== env.CLOUDFLARE_ACCOUNT_ID)
  )
    throw Error(
      "Select the destination account and prepare a separate service first.",
    );
  const target =
    step !== "archive"
      ? { ...source, url: plan.url, token: plan.token, events: true }
      : null;
  const after = target && endpoint(target);
  if (after) {
    const health =
      step === "prepare"
        ? await waitForDeployment(after)
        : await after.health();
    if (
      health.app !== "1a2o-private-sync" ||
      !health.encrypted ||
      health.events !== true
    )
      throw Error(
        "The destination is missing encrypted sync or live notifications.",
      );
    await checkSocket(target);
  }
  if (step !== "activate") {
    const counts = {};
    const verified = {};
    for (const workspace of workspaces) {
      const entries = await archive(before, workspace, directory);
      counts[workspace] = entries.length;
      if (after)
        verified[workspace] = await copyHistory(after, workspace, entries);
    }
    if (after) {
      plan.verified = verified;
      await verifiedHeads(before, after, plan);
      await save(plan);
    }
    return { step, verifiedRevisions: counts, activeServiceChanged: false };
  }
  const heads = await verifiedHeads(before, after, plan);
  await activateCopy({ existing, directory, hostKey, original, target, heads });
  return { step, activeServiceChanged: true };
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, "../..");
  applyWindowsProxy(process.env);
  if (process.env.HTTPS_PROXY || process.env.https_proxy)
    setGlobalProxyFromEnv(process.env);
  const env = { ...process.env };
  if (process.argv[2] === "prepare" && !env.CLOUDFLARE_ACCOUNT_ID)
    throw Error(
      "Select the new account explicitly with CLOUDFLARE_ACCOUNT_ID.",
    );
  try {
    process.loadEnvFile(resolve(root, "apps/web/.env.local"));
    const existing = resolve(root, ".context/sync");
    const result = await withFileLock(
      resolve(existing, "migration"),
      () => move({ existing, hostKey: localKey(), env, step: process.argv[2] }),
      { waitMs: 0, busyMessage: "An account transfer is already running." },
    );
    console.log(JSON.stringify(result));
  } catch (error) {
    // Never print an unparsed response body, credentials, or a full command.
    console.error(
      error instanceof SyntaxError
        ? "Invalid response or configuration."
        : error.message
            .split("\n")[0]
            .replace(/https?:\/\/[^\s]+/g, "[service]")
            .replace(/[\w-]{30,}/g, "[private]"),
    );
    process.exitCode = 1;
  }
}
