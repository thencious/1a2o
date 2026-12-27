import { spawn } from "node:child_process";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { withServiceLock } from "./service-lock.mjs";
import {
  root,
  app,
  data as context,
  tools,
  prepareEnvironment,
  ensureCronSecret,
  withStartupLock,
  start,
  stopWeb,
} from "./local-services.mjs";
import { randomUUID } from "node:crypto";
import { buildProgress } from "../../apps/web/utils/local-update/progress.mjs";
import { watchBuildOutput } from "./build-progress-output.mjs";
import {
  activeReleaseDirectory,
  switchRelease,
  validateReleaseDirectory,
  writeReleaseFile,
  writeReleaseStatus,
} from "./release-policy.mjs";
import {
  assertComplete,
  packageRelease,
  pruneReleases,
} from "./release-storage.mjs";
import { prepareWebRelease } from "./web-runtime.mjs";
import {
  buildPersonalPanel,
  stagePanel,
} from "../phone-agents/panel-release.mjs";

const statusFile = resolve(context, "update-status.json");
const pointer = resolve(context, "active-web-build.json");
const previousPointer = resolve(context, "previous-web-build.json");
const lock = resolve(context, "update.lock");
const began = performance.now();

prepareEnvironment();
try {
  await withServiceLock(lock, update, { waitMs: 0 });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

async function update() {
  const previous = activeReleaseDirectory(root);
  const requested = requestedRelease();
  const candidate =
    requested ?? `.next-releases/${Date.now()}-${randomUUID().slice(0, 8)}`;
  if (candidate === previous) {
    console.log("This release is already installed.");
    return;
  }
  const times = {};
  const metrics = {};
  let rollbackPointer;
  let staged;
  let progress = buildProgress("prepare");
  try {
    if (!requested) {
      report("building");
      // The optional signed mobile panel ships with this exact release. An
      // unsuccessful build must not switch either screen to the new assets.
      const [desktop, panel] = await Promise.allSettled([
        measure("compile", () => compile(advance)),
        measure("phonePanel", buildPersonalPanel),
      ]);
      if (desktop.status === "rejected") throw desktop.reason;
      if (panel.status === "rejected") throw panel.reason;
      report("building", undefined, "package");
      metrics.runtime = await measure("package", () =>
        packageRelease(root, previous, candidate),
      );
      await stagePanel(candidate, panel.value);
      console.log("Production runtime", metrics.runtime);
    }
    assertComplete(resolve(app, candidate));
    report("checking", undefined, "check");
    ensureCronSecret();
    staged = await measure("probe", () => prepareWebRelease(root, candidate));
    metrics.shell = staged.metrics;
    console.log("Checked browser assets", metrics.shell);
    report("switching", undefined, "install");
    rollbackPointer = await measure("install", () =>
      withStartupLock(() => activate(previous, candidate, staged)),
    );
    times.total = Math.round(performance.now() - began);
    report("ready");
    console.log("Update milliseconds:", JSON.stringify(times));
  } catch (error) {
    report("failed", error.message);
    throw error;
  } finally {
    await staged?.dispose();
  }
  await retireOldReleases(rollbackPointer);

  async function measure(stage, run) {
    const start = performance.now();
    try {
      return await run();
    } finally {
      times[stage] = Math.round(performance.now() - start);
    }
  }

  function advance(next) {
    if (next.percent < progress.percent) return;
    progress = next;
    try {
      writeStatus("building");
    } catch {
      /* Progress polling must not interrupt compilation. */
    }
  }

  function report(phase, error, stage) {
    if (stage) progress = buildProgress(stage);
    writeStatus(phase, error);
    console.log("Local update:", phase);
  }

  function writeStatus(phase, error) {
    writeReleaseStatus(statusFile, {
      pid: process.pid,
      phase,
      candidate,
      at: new Date().toISOString(),
      times,
      metrics,
      progress: phase === "ready" ? { ...progress, percent: 100 } : progress,
      error,
    });
  }
}

async function activate(previous, candidate, staged) {
  if (activeReleaseDirectory(root) !== previous)
    throw new Error("The installed version changed during this build.");
  const destination = resolve(app, candidate);
  const worker = resolve(app, "public/sw.js");
  const backup = existsSync(worker) ? readFileSync(worker) : null;
  const oldPointer = existsSync(pointer) ? readFileSync(pointer) : null;
  await switchRelease({
    previous,
    candidate,
    checkCandidate: () => assertComplete(destination),
    stopWeb,
    writeActive: (directory) => {
      if (directory === previous && oldPointer)
        writeReleaseFile(pointer, oldPointer);
      else
        writeReleaseFile(
          pointer,
          JSON.stringify({ directory, installedAt: new Date().toISOString() }),
        );
    },
    installAssets: () =>
      writeReleaseFile(worker, readFileSync(resolve(destination, "sw.js"))),
    restoreAssets: () => {
      if (backup) writeReleaseFile(worker, backup);
      else if (existsSync(worker)) unlinkSync(worker);
    },
    startWeb: async (directory) => {
      if (directory === previous) return start();
      try {
        await start("ensure", staged);
        await staged.commit();
      } catch (error) {
        await staged.dispose();
        throw error;
      }
    },
  });
  return oldPointer ?? JSON.stringify({ directory: previous });
}

async function retireOldReleases(rollbackPointer) {
  try {
    writeReleaseFile(previousPointer, rollbackPointer);
    const retired = await pruneReleases(root);
    if (retired.removed) console.log("Retired releases:", retired.removed);
  } catch (error) {
    console.warn("Release cleanup deferred:", error.message);
  }
}

function compile(advance) {
  const pnpm = resolve(tools, "pnpm/node_modules/pnpm/bin/pnpm.cjs");
  return new Promise((done, reject) => {
    const child = spawn(
      process.execPath,
      [pnpm, "--filter", "inbox-zero-ai", "build"],
      {
        cwd: root,
        env: { ...process.env, LOCAL_NEXT_BUILD_DIR: ".next-candidate" },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 1_750_000,
      },
    );
    watchBuildOutput(child.stdout, process.stdout, advance);
    watchBuildOutput(child.stderr, process.stderr, advance);
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) done();
      else
        reject(
          new Error(
            "Compilation failed. The installed version was left running.",
          ),
        );
    });
  });
}

function requestedRelease() {
  const index = process.argv.indexOf("--install-candidate");
  let directory;
  if (index >= 0) directory = process.argv[index + 1];
  else if (process.argv.includes("--install-latest"))
    directory = JSON.parse(readFileSync(statusFile, "utf8")).candidate;
  else return null;
  if (!validateReleaseDirectory(directory).startsWith(".next-releases/"))
    throw new Error("Only packaged releases can be installed");
  return directory;
}
