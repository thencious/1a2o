import { spawn, execFileSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  appendFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { connect } from "node:net";
import { delimiter, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { activeReleaseDirectory, writeReleaseFile } from "./release-policy.mjs";
import { isWebReady, waitForWeb, webArguments } from "./web-runtime.mjs";
import { drainWeb, newWebInstance } from "./web-drain.mjs";
import { withServiceLock } from "./service-lock.mjs";
import {
  readServices,
  serviceProcess,
  workers,
  existingWorker,
  workerInputs,
} from "./service-process.mjs";
import { openServiceLogs } from "./service-logs.mjs";
import { webLaunchEnvironment } from "./windows-proxy.mjs";

export const root = resolve(import.meta.dirname, "../..");
export const app = resolve(root, "apps/web");
export const tools = resolve(root, "../tools");
const nodeDir = resolve(tools, "node-v24.22.1-win-x64");
export const node = resolve(nodeDir, "node.exe");
const pg = resolve(tools, "postgresql16/pgsql/bin");
export const data = resolve(root, ".context");
const statePath = resolve(data, "local-processes.json");
export function prepareEnvironment() {
  process.chdir(root);
  process.loadEnvFile(resolve(root, "apps/web/.env.local"));
  process.env.PATH = [
    nodeDir,
    resolve(tools, "pnpm"),
    "C:\\Program Files\\Git\\bin",
    process.env.PATH,
  ].join(delimiter);
  process.env.NODE_ENV = "production";
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  delete process.env.TSX_TSCONFIG_PATH;
  delete process.env.LOCAL_NEXT_BUILD_DIR;
  mkdirSync(resolve(data, "logs"), { recursive: true });
}

export function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: root,
    windowsHide: true,
    timeout: 60_000,
    stdio: "inherit",
    ...options,
  });
}

export function ensureDatabase() {
  const status = spawn(
    pgPath("pg_ctl"),
    ["-D", resolve(data, "postgres"), "status"],
    { windowsHide: true, stdio: "ignore" },
  );
  return new Promise((done, reject) => {
    status.on("error", reject);
    status.on("exit", (code) => {
      try {
        if (code !== 0)
          run(pgPath("pg_ctl"), [
            "-D",
            resolve(data, "postgres"),
            "-l",
            resolve(data, "logs/postgres.log"),
            "-o",
            "-h 127.0.0.1 -p 5433",
            "-w",
            "start",
          ]);
        done();
      } catch (error) {
        reject(error);
      }
    });
  });
}

function pgPath(name) {
  return resolve(pg, `${name}.exe`);
}

async function listening(port) {
  return new Promise((done) => {
    const socket = connect({ port, host: "127.0.0.1" });
    socket.setTimeout(500);
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
    socket.once("timeout", () => {
      socket.destroy();
      done(false);
    });
  });
}

export async function stop() {
  const services = readServices(statePath);
  // Stop writers before the web server, and the database last.
  for (const entry of [...services.values()].reverse()) {
    await serviceProcess(entry, { stop: true });
  }
  if (existsSync(statePath)) unlinkSync(statePath);
  const pgStatus = spawn(
    pgPath("pg_ctl"),
    ["-D", resolve(data, "postgres"), "status"],
    { windowsHide: true, stdio: "ignore" },
  );
  const pgRunning = await new Promise((done) => {
    pgStatus.on("exit", (code) => done(code === 0));
    pgStatus.on("error", () => done(false));
  });
  if (pgRunning)
    run(
      pgPath("pg_ctl"),
      ["-D", resolve(data, "postgres"), "-m", "fast", "-w", "stop"],
      { stdio: "ignore" },
    );
  console.log("1a2o local services stopped.");
}

export function withStartupLock(run) {
  return withServiceLock(resolve(data, "startup.lock"), run);
}

export async function stopWeb() {
  const web = readServices(statePath).get("web");
  if (await drainWeb(web)) return;
  // A verified stop already waited for process exit. The new listener's
  // exclusive bind detects a port race without waiting for a failed TCP probe.
  if (web && (await serviceProcess(web, { stop: true }))) return;
  if (await listening(3000))
    throw new Error("Could not verify the web server identity");
}

async function waitForPort(port) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await listening(port)) return;
    await delay(500);
  }
  throw new Error(`Service on port ${port} failed. Check .context/logs`);
}

// Check all ports together. On Windows, a refused loopback connection can
// otherwise cost a full timeout per service on every cold launch.
export async function ensurePorts(
  servers,
  startService,
  probe = listening,
  ready = waitForPort,
) {
  const available = await Promise.all(servers.map(({ port }) => probe(port)));
  const pending = [];
  for (const [
    index,
    { name, port, command = node, args, cwd, required },
  ] of servers.entries()) {
    if (available[index]) continue;
    startService(name, command, args, cwd);
    if (required) pending.push(port);
  }
  await Promise.all(pending.map((port) => ready(port)));
}

function localServers() {
  const servers = [
    {
      name: "redis",
      port: 6380,
      command: resolve(tools, "garnet/net10.0/GarnetServer.exe"),
      args: [
        "--bind",
        "127.0.0.1",
        "--port",
        "6380",
        "--lua",
        "--memory",
        "256m",
        "--index",
        "16m",
      ],
      cwd: data,
      required: true,
    },
    {
      name: "openrouter",
      port: 3010,
      args: ["scripts/local-openrouter/gateway.mjs"],
      required: true,
    },
    {
      name: "redis-http",
      port: 8079,
      args: ["--import", "tsx", "apps/web/scripts/local-redis-http.ts"],
      required: true,
    },
  ];
  if (process.env.LOCAL_AGENTS_ENABLED === "true")
    servers.push({
      name: "agents",
      port: 3011,
      args: ["scripts/local-agents/server.mjs"],
    });
  const network = resolve(data, "mobile/network.json");
  if (existsSync(network) && JSON.parse(readFileSync(network, "utf8")).enabled)
    servers.push({
      name: "mobile-network",
      port: 3012,
      args: ["scripts/mobile/network-proxy.mjs"],
    });
  return servers;
}

export async function start(command = "ensure", staged) {
  const services = readServices(statePath);
  const restart = {
    "restart-web": ["web"],
    "restart-ai": ["ai-worker", "openrouter"],
    "restart-mail-jobs": ["mail-jobs"],
  };
  for (const name of restart[command] ?? []) {
    if (name === "web") await stopWeb();
    else await serviceProcess(services.get(name), { stop: true });
  }
  const buildDirectory = activeReleaseDirectory(root);
  if (!existsSync(resolve(root, "apps/web", buildDirectory, "BUILD_ID")))
    throw new Error(
      "No installed production build is available. Run Build 1a2o.cmd.",
    );
  const record = () =>
    writeReleaseFile(
      statePath,
      JSON.stringify({ children: [...services.values()] }, null, 2),
    );
  // Activation follows the old listener releasing its port. The candidate
  // verified its backend on the private port and remains owned by the
  // installer until all service checks finish. Rollback also covers those.
  if (staged) {
    services.set("web", await staged.activate());
    record();
  }
  let webRunning = !staged && (await listening(3000));
  ensureCronSecret();
  const { webEnvironment, proxyKey } = webLaunchEnvironment();
  if (webRunning && command === "refresh-web-proxy") {
    const web = services.get("web");
    if (web?.proxyKey === proxyKey) return;
    await stopWeb();
    webRunning = false;
  }
  if (webRunning && !(await isWebReady(3000, 45000))) {
    await delay(250);
    if (await listening(3000)) {
      if (!(await serviceProcess(services.get("web"), { stop: true })))
        throw new Error(
          "Another app is using port 3000. No unrelated process was stopped.",
        );
    }
    webRunning = false;
  }
  function service(name, command, args, cwd = root, extras = {}) {
    const [out, err] = openServiceLogs(resolve(data, "logs"), name);
    const environment =
      name === "web" || name === "workspace-sync" || name === "phone-agents"
        ? { ...webEnvironment, CRON_SECRET: process.env.CRON_SECRET }
        : { ...process.env };
    delete environment.LOCAL_NEXT_BUILD_DIR;
    const instance = name === "web" ? newWebInstance() : undefined;
    if (instance) environment.LOCAL_WEB_INSTANCE = instance;
    if (name === "web" && buildDirectory !== ".next")
      environment.LOCAL_NEXT_BUILD_DIR = buildDirectory;
    const child = spawn(command, args, {
      cwd,
      env: environment,
      windowsHide: true,
      detached: true,
      stdio: ["ignore", out, err],
    });
    closeSync(out);
    closeSync(err);
    child.once("error", () => {
      console.error(`${name} failed to start; check .context/logs`);
      process.exitCode = 1;
    });
    services.set(name, {
      name,
      ...extras,
      ...(name === "web" ? { proxyKey, instance } : {}),
      pid: child.pid,
      started: new Date().toISOString(),
    });
    record();
    child.unref();
    return child;
  }
  await Promise.all([ensureDatabase(), ensurePorts(localServers(), service)]);
  const enabled = workers.filter((worker) => {
    if (worker.name === "phone-agents")
      return process.env.LOCAL_AGENTS_ENABLED === "true" &&
        existsSync(resolve(data, "phone-agents/config.enc"));
    if (worker.name === "workspace-sync")
      return existsSync(resolve(data, "sync/config.enc"));
    return worker.name !== "ai-worker" || process.env.OPENROUTER_API_KEY;
  });
  const coldStart =
    !webRunning && !staged
      ? service("web", node, webArguments(3000), app)
      : null;
  // Verify worker identity in parallel with web startup. New jobs wait for auth.
  const [jobs] = await Promise.all([
    Promise.all(
      enabled.map(async (worker) => {
        const inputs = workerInputs(worker);
        if (worker.name === "workspace-sync" || worker.name === "phone-agents")
          inputs.hash += proxyKey;
        const owner = await existingWorker(
          data,
          worker,
          services.get(worker.name),
          webRunning ? null : inputs,
        );
        return { worker, inputs, owner };
      }),
    ),
    coldStart && waitForWeb(3000, coldStart),
  ]);
  for (const { worker, inputs, owner } of jobs) {
    if (owner) services.set(worker.name, owner);
    else
      service(
        worker.name,
        node,
        [resolve(import.meta.dirname, worker.script ?? `${worker.name}.mjs`)],
        root,
        { workerHash: inputs.hash },
      );
  }
  record();
  console.log("1a2o ready at http://localhost:3000/login");
  console.log("Stop with Stop 1a2o.cmd. Logs are in .context/logs.");
}

export function ensureCronSecret() {
  if (!process.env.CRON_SECRET) {
    const secret = randomBytes(32).toString("hex");
    appendFileSync(
      resolve(root, "apps/web/.env.local"),
      `\nCRON_SECRET=${secret}\n`,
    );
    process.env.CRON_SECRET = secret;
  }
}
