// Inspect the installed release. No database or access to an account is needed
// for the default report. --probe starts short-lived loopback servers.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import {
  activeReleaseDirectory,
  releaseFiles,
} from "../local-openrouter/release-policy.mjs";
import { probeRelease } from "../local-openrouter/web-runtime.mjs";

const root = resolve(import.meta.dirname, "../..");
const app = join(root, "apps/web");
const directory = activeReleaseDirectory(root);
const release = join(app, directory);
if (!existsSync(join(release, "BUILD_ID")))
  throw new Error("Build and install the app before measuring it.");
const { evalManifest } = createRequire(join(app, "package.json"))(
  "next/dist/server/load-manifest.external",
);
const workspaces = [
  "mail",
  "messages",
  "contacts",
  "agents",
  "todo",
  "notes",
  "calendars",
  "assistant",
  "automation",
];
const entryJsBytes = {};
for (const workspace of workspaces) {
  const file = join(
    release,
    "server/app/(app)/[emailAccountId]",
    workspace,
    "page_client-reference-manifest.js",
  );
  const [manifest] = Object.values(
    evalManifest(file, true, new Map()).__RSC_MANIFEST,
  );
  const names = new Set(Object.values(manifest.entryJSFiles).flat());
  let bytes = 0;
  for (const name of names) bytes += statSync(join(release, name)).size;
  entryJsBytes[workspace] = bytes;
}

const report = { directory, ...folderSize(release), entryJsBytes };
const path = join(root, ".context/update-status.json");
if (existsSync(path)) {
  const { phase, candidate, times, metrics } = JSON.parse(
    readFileSync(path, "utf8"),
  );
  if (phase === "ready" && candidate === directory) {
    report.updateMs = times;
    report.metrics = metrics;
  }
}
if (process.argv.includes("--probe")) {
  const { prepareEnvironment } = await import(
    "../local-openrouter/local-services.mjs"
  );
  prepareEnvironment();
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(await probeRelease(root, directory));
  report.readyMs = runs.map(({ readyMs }) => readyMs);
  report.medianReadyMs = report.readyMs.toSorted((a, b) => a - b)[1];
  report.shell = runs[0];
}
console.log(JSON.stringify(report, null, 2));

function folderSize(folder) {
  let logicalBytes = 0;
  let files = 0;
  for (const { bytes } of releaseFiles(folder)) {
    logicalBytes += bytes;
    files++;
  }
  return { logicalBytes, files };
}
