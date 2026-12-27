import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const commands = new Map([
  ["web", "next.*start|local-openrouter[\\\\/]web-server[.]mjs"],
  ["openrouter", "gateway[.]mjs"],
  ["redis", "GarnetServer[.]exe"],
  ["redis-http", "local-redis-http[.]ts"],
  ["agents", "local-agents[\\\\/]server[.]mjs"],
  ["workspace-sync", "sync[\\\\/]worker[.]mjs"],
  ["phone-agents", "phone-agents[\\\\/]worker[.]mjs"],
  ["mobile-network", "network-proxy[.]mjs"],
  ["ai-worker", "ai-worker[.]mjs"],
  ["mail-jobs", "mail-jobs[.]mjs"],
]);

export function readServices(file) {
  const records = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8")).children
    : [];
  return new Map(
    records
      .filter((item) => commands.has(item.name))
      .map((item) => [item.name, item]),
  );
}

// Check creation time and command in the same process that acts on the PID.
// All interpolated values are validated numbers, ISO dates or fixed patterns.
export async function serviceProcess(entry, { stop = false } = {}) {
  const pattern = commands.get(entry?.name);
  const pid = entry?.pid;
  if (
    !pattern ||
    !Number.isSafeInteger(pid) ||
    pid <= 0 ||
    !Number.isFinite(Date.parse(entry.started))
  )
    return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
  const started = new Date(entry.started).toISOString();
  const script = `
    $service = Get-Process -Id ${pid} -ErrorAction SilentlyContinue
    if (!$service) {exit 3}
    if ([Math]::Abs(($service.StartTime.ToUniversalTime()-[DateTime]::Parse('${started}').ToUniversalTime()).TotalSeconds) -ge 5) {exit 3}
    $details = Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' -ErrorAction Stop
    if (!$details -or $details.CommandLine -notmatch '${pattern}') {exit 3}
    ${
      stop
        ? `Stop-Process -InputObject $service -Force -ErrorAction Stop
    if (!$service.WaitForExit(5000)) {exit 1}`
        : ""
    }
  `;
  try {
    await run(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      {
        windowsHide: true,
        timeout: 10000,
      },
    );
    return true;
  } catch (error) {
    if (error.code === 3) return false;
    throw new Error(`Unable to verify ${entry.name} process`, {
      cause: error,
    });
  }
}

export const workers = [
  {
    name: "phone-agents",
    script: "../phone-agents/worker.mjs",
    status: "phone-agents/worker.json",
    inputs: [
      "../phone-agents/chat.mjs",
      "../phone-agents/controls.mjs",
      "../phone-agents/display.mjs",
      "../phone-agents/panel-release.mjs",
      "../phone-agents/pair-screen.py",
      "../local-agents/scheduled-calls.mjs",
      "../../apps/web/utils/actions/agents.validation.ts",
      "../../apps/web/utils/agents/phone/frames.mjs",
      "../phone-agents/local.mjs",
      "../phone-agents/host.mjs",
      "../phone-agents/storage.mjs",
      "../../apps/web/utils/agents/phone/protocol.mjs",
      "../../apps/web/utils/agents/conversation-index.ts",
      "../../apps/web/utils/agents/saved-conversations.ts",
      "../../apps/web/utils/storage/files.mjs",
      "../../apps/web/utils/todo/cloud-sync-core.mjs",
      "../../.context/phone-agents/config.enc",
    ],
  },
  {
    name: "workspace-sync",
    script: "../sync/worker.mjs",
    status: "sync/worker.lock",
    inputs: [
      "../sync/workspace-sync.mjs",
      "../sync/channel.mjs",
      "../../apps/web/public/open-todo-zero/sync-events.mjs",
      "../../apps/web/utils/todo/cloud-sync-core.mjs",
      "../../apps/web/utils/storage/files.mjs",
      "../../apps/web/public/open-todo-zero/workspace-data.mjs",
      "../../.context/sync/config.enc",
    ],
  },
  {
    name: "ai-worker",
    status: "local-ai/status.json",
    inputs: [
      "queue.mjs",
      "retry-policy.mjs",
      "../../apps/web/utils/storage/files.mjs",
      "../../apps/web/utils/ai-routing/files.mjs",
    ],
  },
  {
    name: "mail-jobs",
    status: "mail-jobs-status.json",
    inputs: [
      "inbound-health.mjs",
      "windows-notifications.mjs",
      "../../apps/web/utils/attention/inbound-health.mjs",
    ],
  },
];

// UI builds should never invalidate a worker's queue lease. Only refresh
// changed worker code or configuration when starting a new web process.
export function workerInputs(worker, base = import.meta.dirname) {
  const inputs = [worker.script ?? `${worker.name}.mjs`, ...worker.inputs];
  const hash = createHash("sha256");
  let latest = 0;
  // Hash file contents so a checkout with unchanged code won't cause a restart.
  for (const input of ["../../apps/web/.env.local", ...inputs]) {
    const path = resolve(base, input);
    latest = Math.max(latest, statSync(path).mtimeMs);
    hash.update(input).update(readFileSync(path));
  }
  return { hash: hash.digest("hex"), latest };
}

export async function existingWorker(
  data,
  worker,
  recorded,
  inputs,
  control = serviceProcess,
) {
  const statusPath = resolve(data, worker.status);
  let owner;
  if (existsSync(statusPath)) {
    try {
      const { pid, startedAt, at } = JSON.parse(
        readFileSync(statusPath, "utf8"),
      );
      owner = {
        name: worker.name,
        pid,
        started: startedAt ?? new Date(at).toISOString(),
      };
    } catch {
      // The launcher record predates the worker's first heartbeat.
    }
  }
  for (const entry of [owner, recorded]) {
    if (!entry) continue;
    const previous = recorded?.pid === entry.pid ? recorded.workerHash : null;
    const stop = Boolean(
      inputs &&
        (previous
          ? previous !== inputs.hash
          : inputs.latest > Date.parse(entry.started)),
    );
    if (await control(entry, { stop }))
      return stop ? null : { ...entry, workerHash: inputs?.hash ?? previous };
  }
  return null;
}
