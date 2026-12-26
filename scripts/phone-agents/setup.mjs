import { env } from "node:process";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { randomKey } from "../../apps/web/utils/agents/phone/protocol.mjs";
import { applyWindowsProxy } from "../local-openrouter/windows-proxy.mjs";
import { probeRelay } from "./host.mjs";
import { vault, directory, issueInstallation, validate } from "./storage.mjs";

const root = resolve(import.meta.dirname, "../..");
const [mode, path] = process.argv.slice(2);
const operatorEnv = { ...process.env };

async function activate(store, input) {
  if (await store.read("config", null))
    throw new Error("This PC already has a relay configuration.");
  const { url, tenant, signature, grant } = JSON.parse(input);
  const config = validate({ url, tenant, signature, grant });
  await probeRelay(config);
  await store.save("config", config);
}

async function publish(store) {
  // Only an operator invokes this command. Keep the signing secret off
  // command lines, out of the worker bundle, and out of PC invites.
  if (await store.read("config", null))
    throw new Error("This PC already has a relay.");
  const operator = (await store.read("operator", null)) ?? {
    name: `onea2o-agents-${randomBytes(6).toString("hex")}`,
    secret: randomKey(),
  };
  if (operator.url) {
    await activate(
      store,
      JSON.stringify(issueInstallation(operator.url, operator.secret)),
    );
    return;
  }
  const cli = env.WRANGLER_CLI;
  if (!cli || !existsSync(cli))
    throw new Error(
      "Set WRANGLER_CLI to your authenticated Wrangler CLI entry file.",
    );
  await store.save("operator", operator);
  const secretFile = resolve(
    directory,
    `invite-${randomBytes(8).toString("hex")}.json`,
  );
  await writeFile(
    secretFile,
    JSON.stringify({ SIGNING_SECRET: operator.secret }),
    { flag: "wx", mode: 0o600 },
  );
  try {
    const child = spawnSync(
      process.execPath,
      [
        cli,
        "deploy",
        "--name",
        operator.name,
        "--config",
        resolve(root, "apps/agent-relay/wrangler.jsonc"),
        "--secrets-file",
        secretFile,
      ],
      {
        cwd: directory,
        windowsHide: true,
        encoding: "utf8",
        timeout: 180_000,
        env: { ...operatorEnv, WRANGLER_SEND_METRICS: "false", NO_COLOR: "1" },
      },
    );
    if (child.status !== 0)
      throw new Error(
        "Deployment failed. Check your Cloudflare login and Workers permissions.",
      );
    const endpoint = child.stdout
      .match(/https:\/\/[a-zA-Z\d.-]+\.workers\.dev\b/g)
      ?.find((x) => x.startsWith(`https://${operator.name}.`));
    if (!endpoint)
      throw new Error("Wrangler did not report the new workers.dev endpoint.");
    operator.url = endpoint.replace(/^https:/, "wss:");
    await store.save("operator", operator);
  } finally {
    await unlink(secretFile);
  }
  await activate(
    store,
    JSON.stringify(issueInstallation(operator.url, operator.secret)),
  );
}

async function run() {
  if (!["deploy", "issue", "import"].includes(mode)) {
    console.log(
      "Usage: node scripts/phone-agents/setup.mjs deploy | issue <new-file> | import <file>",
    );
    return;
  }
  process.loadEnvFile(resolve(root, "apps/web/.env.local"));
  if (
    process.env.LOCAL_AGENTS_ENABLED !== "true" ||
    !process.env.LOCAL_AGENTS_OWNER_ID ||
    !process.env.INTERNAL_API_KEY
  )
    throw new Error("Set up local Agents first.");
  applyWindowsProxy(process.env);
  if (mode === "deploy") applyWindowsProxy(operatorEnv);
  const store = vault();
  await mkdir(directory, { recursive: true });
  if (mode === "deploy") await publish(store);
  if (mode === "issue") {
    const operator = await store.read("operator");
    if (!operator.url || !path)
      throw new Error("Deploy a relay and specify a new invite filename.");
    const ticket = issueInstallation(operator.url, operator.secret);
    await writeFile(resolve(path), JSON.stringify(ticket), {
      mode: 0o600,
      flag: "wx",
    });
    console.log(
      "Relay invitation saved. Share this file privately with one PC owner.",
    );
    return;
  }
  if (mode === "import") {
    let input = "";
    if (path) input = await readFile(resolve(path), "utf8");
    else
      for await (const chunk of process.stdin) {
        input += chunk;
        if (input.length > 2048) throw new Error("Invalid invitation.");
      }
    await activate(store, input);
  }
  console.log(
    "Relay verified. Open 1a2o and choose Settings → Agents → Pair phone.",
  );
}
run().catch((error) => {
  console.error(
    error instanceof SyntaxError || error.code
      ? "Could not read or save the relay configuration."
      : error.message,
  );
  process.exitCode = 1;
});
