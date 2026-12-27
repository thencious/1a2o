import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { atomicWrite, readJson } from "../../apps/web/utils/storage/files.mjs";

const source = resolve(import.meta.dirname, "../../apps/sync-worker");
const deployName = () => `onea2o-sync-${randomBytes(7).toString("hex")}`;

// Keep the project .env and end-user data out of Wrangler's environment.
// Never print the raw CLI output: it may include account details or a secret.
export function wrangler(env, cwd) {
  if (!env.WRANGLER_CLI)
    throw Error("Choose the installed Wrangler CLI first.");
  return (...args) => {
    const child = spawnSync(process.execPath, [env.WRANGLER_CLI, ...args], {
      cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 180_000,
      env: { ...env, WRANGLER_SEND_METRICS: "false", NO_COLOR: "1" },
    });
    if (child.status !== 0) {
      const raw = `${child.stderr} ${child.stdout}`;
      if (/not logged in|not authenticated|token has expired/i.test(raw))
        throw Error("Sign in to the destination Cloudflare account.");
      if (
        /register.*workers\.dev|subdomain.*required|do not have a.*subdomain/i.test(
          raw,
        )
      )
        throw Error(
          "Set up a workers.dev subdomain in the destination account.",
        );
      const code = raw.match(/\[code: (\d+)\]/)?.[1];
      throw Error(
        "Cloudflare " +
          args.slice(0, args[0] === "d1" ? 2 : 1).join(" ") +
          " failed" +
          (code ? ` with provider code ${code}` : "") +
          ". Check the destination account and permissions.",
      );
    }
    return child.stdout;
  };
}
export function chooseAccount(identity, requested) {
  const accounts = (identity?.accounts ?? []).filter((a) =>
    /^[a-f0-9]{32}$/i.test(a.id),
  );
  const matches = requested
    ? accounts.filter((a) => a.id === requested)
    : accounts;
  if (matches.length !== 1)
    throw Error("Select exactly one destination via CLOUDFLARE_ACCOUNT_ID.");
  return matches[0].id;
}
export function confirmNewAccount(databases, oldId) {
  if (
    !Array.isArray(databases) ||
    !oldId ||
    databases.some((db) => !(db.uuid || db.id))
  )
    throw Error("Cannot verify the destination against the existing database.");
  if (databases.some((db) => (db.uuid || db.id) === oldId))
    throw Error(
      "This is the old Cloudflare account. Choose the new account to continue.",
    );
}

export async function provision({
  directory,
  existing,
  env,
  load,
  save,
  run = wrangler(env, directory),
}) {
  await mkdir(directory, { recursive: true });
  const account = chooseAccount(
    JSON.parse(run("whoami", "--json")),
    env.CLOUDFLARE_ACCOUNT_ID,
  );
  env.CLOUDFLARE_ACCOUNT_ID = account;
  const list = () => JSON.parse(run("d1", "list", "--json"));
  let databases = list();
  const old = await readJson(resolve(existing, "wrangler.json"));
  confirmNewAccount(databases, old?.d1_databases?.[0]?.database_id);
  const plan = (await load()) ?? {
    account,
    name: deployName(),
    token: randomBytes(32).toString("hex"),
  };
  if (plan.account !== account)
    throw Error(
      "Sign in to the same destination account used for this transfer.",
    );
  await save(plan);
  const matching = (table) => table.find((db) => db.name === plan.name);
  if (!matching(databases)) {
    if (plan.database)
      throw Error("Previously created destination database is missing.");
    run("d1", "create", plan.name, "--update-config=false");
    databases = list();
  }
  const db = matching(databases);
  const database = db?.uuid ?? db?.id;
  if (!database || (plan.database && plan.database !== database))
    throw Error("Cannot confirm the destination database.");
  plan.database = database;
  await save(plan);
  const template = JSON.parse(
    await readFile(resolve(source, "wrangler.example.jsonc"), "utf8"),
  );
  const config = resolve(directory, "wrangler.json");
  const binding = {
    binding: "DB",
    database_name: plan.name,
    database_id: database,
  };
  await atomicWrite(
    config,
    JSON.stringify(
      {
        ...template,
        account_id: account,
        name: plan.name,
        main: relative(directory, resolve(source, "src/worker.mjs")).replaceAll(
          "\\",
          "/",
        ),
        vars: old.vars?.CLIENT_ORIGINS
          ? { CLIENT_ORIGINS: old.vars.CLIENT_ORIGINS }
          : {},
        d1_databases: [binding],
      },
      null,
      2,
    ),
  );
  if (!plan.schema) {
    run(
      "d1",
      "execute",
      plan.name,
      "--remote",
      "--yes",
      "--config",
      config,
      "--file",
      resolve(source, "schema.sql"),
    );
    plan.schema = true;
    await save(plan);
  }
  if (!plan.url) {
    const secretFile = resolve(
      directory,
      `${randomBytes(16).toString("hex")}.json`,
    );
    await writeFile(secretFile, JSON.stringify({ SYNC_TOKEN: plan.token }), {
      flag: "wx",
      mode: 0o600,
    });
    try {
      const output = run(
        "deploy",
        "--config",
        config,
        "--secrets-file",
        secretFile,
      );
      plan.url = output
        .match(/https:\/\/[\w.-]+\.workers\.dev\b/g)
        ?.find((s) => s.startsWith(`https://${plan.name}.`));
      if (!plan.url)
        throw Error("Cloudflare did not confirm a new workers.dev endpoint.");
      await save(plan);
    } finally {
      await unlink(secretFile);
    }
  }
  return plan;
}
