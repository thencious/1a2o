// This command builds and installs a real local release. Measure the same
// process Build 1a2o.cmd launches, excluding its final pause for a keypress.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { createInterface } from "node:readline";
import { progressFromBuildLine } from "../../apps/web/utils/local-update/progress.mjs";
import { activeReleaseDirectory } from "../local-openrouter/release-policy.mjs";
import { isWebReady } from "../local-openrouter/web-runtime.mjs";

const root = resolve(import.meta.dirname, "../..");
const previous = activeReleaseDirectory(root);
const startedAt = new Date().toISOString();
const start = performance.now();
const elapsed = () => Math.round(performance.now() - start);
const child = spawn(
  process.execPath,
  ["scripts/local-openrouter/local.mjs", "build"],
  { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);

// These are timestamps relative to process launch. The installer's own
// stage timers below are durations and deliberately exclude final cleanup.
const milestonesMs = {};
let readyMs;
for (const stream of [child.stdout, child.stderr]) {
  const lines = createInterface({ input: stream, crlfDelay: Number.POSITIVE_INFINITY });
  lines.on("line", (line) => {
    const ms = elapsed();
    const progress = progressFromBuildLine(line);
    if (progress) milestonesMs[progress.stage] ??= ms;
    if (line.trim() === "Local update: ready") readyMs = ms;
    console.error(`[${(ms / 1000).toFixed(3)}s]`, line);
  });
}
const [exit, signal] = await once(child, "close");
const commandMs = elapsed();
if (exit !== 0) throw new Error(`Update failed with ${signal ?? exit}`);

const { phase, candidate, times } = JSON.parse(
  readFileSync(join(root, ".context/update-status.json"), "utf8"),
);
if (
  readyMs == null ||
  phase !== "ready" ||
  candidate === previous ||
  candidate !== activeReleaseDirectory(root)
) {
  throw new Error("A newly installed release could not be confirmed.");
}
if (!(await isWebReady(3000, 10_000))) {
  throw new Error("The installed app failed its local health check.");
}
console.log(
  JSON.stringify(
    {
      startedAt,
      candidate,
      readyMs,
      commandMs,
      healthConfirmedMs: elapsed(),
      milestonesMs,
      stagesMs: times,
    },
    null,
    2,
  ),
);
