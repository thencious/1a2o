import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempDisposable, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  atomicWrite,
  readJson,
  readText,
} from "../../apps/web/utils/storage/files.mjs";
import {
  packCloudState,
  seal,
  unseal,
} from "../../apps/web/utils/todo/cloud-sync-core.mjs";
import { move, waitForDeployment } from "./move.mjs";
import { chooseAccount, confirmNewAccount, provision } from "./provision.mjs";
import { syncEndpoint, workspaces } from "./transfer.mjs";
import { startTestWorker } from "./worker-fixture.mjs";
import { createWorkspaceSync } from "./workspace-sync.mjs";

const id = () => randomBytes(32).toString("hex");
const account = id().slice(0, 32);
test("a new address can finish provisioning without relaxing TLS or retrying permission errors", async () => {
  const waits = [];
  let tries = 0;
  const health = async () => {
    if (++tries < 4)
      throw new TypeError("fetch failed", {
        cause: { code: "ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE" },
      });
    return { events: true };
  };
  const pause = async (ms) => {
    waits.push(ms);
  };
  assert.deepEqual(await waitForDeployment({ health }, pause), {
    events: true,
  });
  assert.deepEqual(waits, [2000, 4000, 8000]);
  await assert.rejects(
    () =>
      waitForDeployment(
        {
          health: async () => {
            throw Error("HTTP 403.");
          },
        },
        pause,
      ),
    /403/,
  );
  assert.equal(waits.length, 3);
});
test("an ambiguous login or a destination containing the original database cannot take over", () => {
  const accounts = [{ id: account }, { id: id().slice(0, 32) }];
  assert.throws(() => chooseAccount({ accounts }), /Select exactly/);
  assert.equal(chooseAccount({ accounts }, account), account);
  assert.throws(
    () => confirmNewAccount([{ uuid: "old" }], "old"),
    /old Cloudflare/,
  );
  assert.throws(
    () => confirmNewAccount([{ name: "incomplete" }], "old"),
    /Cannot verify/,
  );
  assert.throws(() => confirmNewAccount([], null), /Cannot verify/);
});

test("a failed deploy removes the temporary secret and resumes using the same isolated database", async () => {
  await using folder = await mkdtempDisposable(resolve(tmpdir(), "move-"));
  const existing = folder.path,
    directory = resolve(existing, "stage");
  await atomicWrite(
    resolve(existing, "wrangler.json"),
    JSON.stringify({ d1_databases: [{ database_id: "old" }] }),
  );
  const databases = [];
  const env = { CLOUDFLARE_ACCOUNT_ID: account };
  let plan,
    deploys = 0,
    schemas = 0;
  const run = (cmd, ...args) => {
    if (cmd === "whoami")
      return JSON.stringify({ accounts: [{ id: account }] });
    if (cmd === "d1" && args[0] === "list") return JSON.stringify(databases);
    if (cmd === "d1" && args[0] === "create") {
      databases.push({ name: args[1], uuid: "new" });
      return "";
    }
    if (cmd === "d1" && args[0] === "execute") {
      schemas++;
      return "";
    }
    if (cmd === "deploy") {
      assert.ok(!args.join(" ").includes(plan.token));
      if (!deploys++) throw Error("Simulated disconnect");
      return `https://${plan.name}.sample.workers.dev`;
    }
    assert.fail("unexpected CLI operation");
  };
  const create = () =>
    provision({
      existing,
      directory,
      env,
      run,
      save: async (value) => {
        plan = structuredClone(value);
      },
      load: async () => plan,
    });
  await assert.rejects(create, /disconnect/);
  assert.deepEqual(await readdir(directory), ["wrangler.json"]);
  const result = await create();
  assert.equal(result.database, "new");
  assert.equal(
    (await readJson(resolve(directory, "wrangler.json"))).account_id,
    account,
  );
  assert.equal(databases.length, 1);
  assert.equal(schemas, 1);
  assert.equal((await create()).url, result.url);
  assert.equal(deploys, 2);
  assert.ok(
    !(await readText(resolve(directory, "wrangler.json"))).includes(plan.token),
  );
});

test("interrupted migration resumes, preserves complete history and refuses a switch if either side changes", {
  skip:
    !process.env.MINIFLARE_MODULE &&
    "Set MINIFLARE_MODULE to a local Miniflare install",
  timeout: 60_000,
}, async (t) => {
  await using folder = await mkdtempDisposable(
    resolve(tmpdir(), "onea2o-transfer-"),
  );
  const data = folder.path,
    existing = resolve(data, "sync");
  const file = (name) => resolve(existing, name);
  const original = await startTestWorker();
  t.after(() => original.dispose());
  const replacement = await startTestWorker();
  t.after(() => replacement.dispose());
  const hostKey = randomBytes(32);
  const source = {
    url: "https://original.example",
    ownerId: "test-owner",
    token: original.secret,
    namespace: randomUUID(),
    key: id(),
  };
  const target = {
    ...source,
    token: replacement.secret,
    url: "https://new.example",
    events: true,
  };
  const sealed = (value) => seal(JSON.stringify(value), hostKey, "v1:");
  const open = async () =>
    JSON.parse(unseal(await readText(file("config.enc")), hostKey, "v1:"));
  await atomicWrite(file("config.enc"), sealed(source));
  await atomicWrite(file("wrangler.json"), JSON.stringify({ name: "old" }));
  await atomicWrite(
    file("recovery.json"),
    JSON.stringify({ format: "1a2o-private-sync-recovery-v1", ...source }),
  );
  let put = 0,
    interrupted = false;
  function endpoint(config) {
    const server = config.url === source.url ? original : replacement;
    return syncEndpoint(config, (url, init) => {
      if (
        server === replacement &&
        init.method === "PUT" &&
        ++put === 3 &&
        !interrupted
      ) {
        interrupted = true;
        throw Error("Network cut during copy");
      }
      const { pathname, search } = new URL(url);
      return fetch(new URL(pathname + search, server.url), init);
    });
  }
  const before = endpoint(source),
    after = endpoint(target);
  const env = { CLOUDFLARE_ACCOUNT_ID: account };
  let stage;
  const create = async ({ load, save, directory }) => {
    stage = directory;
    await atomicWrite(
      resolve(directory, "wrangler.json"),
      JSON.stringify({ name: "new", main: "../../../worker.mjs" }),
    );
    const current = (await load()) ?? {
      account,
      token: target.token,
      url: target.url,
    };
    await save(current);
    return current;
  };
  const state = { workspaces: {} };
  const saveLocal = async (name, snapshot) => {
    const fileName = createWorkspaceSync({
      workspace: name,
      data,
      hostKey,
      config: source,
    }).filename;
    await atomicWrite(fileName, sealed(snapshot));
    state.workspaces[name] = { revision: snapshot.revision, pending: false };
    await atomicWrite(file("status.json"), JSON.stringify(state));
  };
  let at = Date.now() - 120_000;
  const make = (n) => ({
    revision: randomUUID(),
    tasks: [{ id: "sample", title: `Private edit ${n}` }],
  });
  async function add(name, snapshot, previous) {
    await before.put(
      name,
      {
        rev: snapshot.revision,
        parent: previous || "pruned-parent",
        at: at++,
        payload: packCloudState(snapshot, Buffer.from(source.key, "hex")),
      },
      previous,
    );
    return snapshot.revision;
  }
  for (const name of workspaces) {
    let parent = null;
    for (let i = 0; i < 5; i++) {
      const snapshot = make(i);
      parent = await add(name, snapshot, parent);
      await saveLocal(name, snapshot);
    }
  }
  const transfer = (step) =>
    move({
      existing,
      hostKey,
      env,
      step,
      endpoint,
      create,
      checkSocket: async () => {},
    });
  assert.equal((await transfer("archive")).verifiedRevisions.notes, 5);
  await assert.rejects(() => transfer("prepare"), /cut during/);
  assert.equal((await open()).url, source.url);
  assert.equal((await after.history("tasks")).length, 2);
  assert.deepEqual((await transfer("prepare")).verifiedRevisions, {
    tasks: 5,
    notes: 5,
  });
  const unsaved = make(6);
  await saveLocal("notes", unsaved);
  await assert.rejects(() => transfer("activate"), /local edits/);
  assert.equal((await open()).url, source.url);
  await add("notes", unsaved, (await before.head("notes")).rev);
  await assert.rejects(() => transfer("activate"), /workspace changed/);
  assert.equal((await open()).url, source.url);
  await transfer("prepare");
  assert.equal((await transfer("activate")).activeServiceChanged, true);
  assert.deepEqual(await open(), target);
  for (const name of workspaces) {
    assert.deepEqual(await before.history(name), await after.history(name));
    assert.deepEqual(await before.head(name), await after.head(name));
  }
  assert.equal((await readJson(file("recovery.json"))).url, target.url);
  assert.equal((await readJson(file("wrangler.json"))).name, "new");
  const old = JSON.parse(
    unseal(
      await readText(resolve(stage, "previous/config.enc")),
      hostKey,
      "v1:",
    ),
  );
  assert.deepEqual(old, source);
  assert.doesNotMatch(
    await readFile(resolve(stage, "plan.enc"), "utf8"),
    /https|Private edit/,
  );
});
