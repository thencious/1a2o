import {
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import {
  activeReleaseDirectory,
  releaseFiles,
  renameReleaseEntry,
  validateReleaseDirectory,
} from "./release-policy.mjs";
import { compactRelease } from "./compact-release.mjs";

const releaseName = /^\d{13}-[0-9a-f]{8}$/;
const assetIndex = "client-assets.json";

export function packageRelease(root, previous, directory) {
  validateReleaseDirectory(previous);
  validateReleaseDirectory(directory);
  const app = realpathSync.native(resolve(root, "apps/web"));
  const stage = join(app, ".next-candidate");
  const releases = join(app, ".next-releases");
  const destination = resolve(app, directory);
  mkdirSync(releases, { recursive: true });
  if (
    !ownedDirectory(stage) ||
    !ownedDirectory(releases) ||
    dirname(destination) !== releases
  ) {
    throw new Error("Invalid release destination");
  }
  assertComplete(stage);
  mkdirSync(destination);
  // Next's typegen output remains at the depth used by next-env.d.ts.
  // Neither it nor the compiler's incremental state is part of the runtime.
  const buildOnly = new Set([
    "cache",
    "types",
    "build",
    "diagnostics",
    "trace",
    "trace-build",
    "turbopack",
  ]);
  for (const name of readdirSync(stage)) {
    if (buildOnly.has(name)) continue;
    renameReleaseEntry(join(stage, name), join(destination, name));
  }
  const size = compactRelease(root, directory, { optimizeServer: true });
  const assets = inheritClientAssets(resolve(app, previous), destination);
  return { ...size, ...assets };
}

export function assertComplete(directory) {
  for (const file of [
    "BUILD_ID",
    "routes-manifest.json",
    "build-manifest.json",
    "sw.js",
  ]) {
    if (
      !lstatSync(join(directory, file), { throwIfNoEntry: false })?.isFile()
    ) {
      throw new Error(`Incomplete candidate: ${file}`);
    }
  }
}

// Keep lazy imports in an already open window working through the next
// deployment. Snapshot what the compiler emitted *before* linking old files.
export function inheritClientAssets(previous, candidate) {
  const source = join(previous, "static");
  const target = join(candidate, "static");
  const current = new Set();
  for (const { file } of releaseFiles(target)) {
    current.add(
      file
        .slice(target.length + 1)
        .split(sep)
        .join("/"),
    );
  }
  writeFileSync(join(candidate, assetIndex), JSON.stringify([...current]), {
    flag: "wx",
  });
  const result = { current: current.size, linked: 0, copied: 0 };
  if (!existsSync(source) || !ownedDirectory(source)) return result;
  for (const name of previousAssets(previous)) {
    if (current.has(name) || !/^[\w-]+\/(?:[\w~-]+\.)+[\w-]+$/.test(name))
      continue;
    const from = resolve(source, name);
    const to = resolve(target, name);
    if (
      !ownedDirectory(dirname(from)) ||
      !lstatSync(from, { throwIfNoEntry: false })?.isFile()
    )
      continue;
    mkdirSync(dirname(to), { recursive: true });
    if (!ownedDirectory(dirname(to)))
      throw new Error("Invalid static directory");
    try {
      linkSync(from, to);
      result.linked++;
    } catch (error) {
      if (!["EXDEV", "EPERM", "ENOTSUP", "EMLINK"].includes(error.code))
        throw error;
      copyFileSync(from, to, constants.COPYFILE_EXCL);
      result.copied++;
    }
  }
  return result;
}

function previousAssets(previous) {
  const index = join(previous, assetIndex);
  if (existsSync(index)) return JSON.parse(readFileSync(index, "utf8"));
  // Older installs already mixed multiple builds into their static folder.
  // Reconstruct that build from its own generated manifests.
  const worker = join(previous, "sw.js");
  if (!existsSync(worker)) return [];
  const urls = readFileSync(worker, "utf8").matchAll(
    /["']\/_next\/static\/([^"'?#]+)["']/g,
  );
  const names = new Set(Array.from(urls, (match) => match[1]));
  const manifest = join(previous, "build-manifest.json");
  if (existsSync(manifest)) {
    const scripts = readFileSync(manifest, "utf8").matchAll(
      /"static\/([^"?#]+)"/g,
    );
    for (const [, name] of scripts) names.add(name);
  }
  // Legacy precaches did not list web fonts. Recover only fonts referenced by
  // this generation's CSS, never the entire media directory.
  const chunks = join(previous, "static/chunks");
  if (ownedDirectory(chunks))
    for (const name of names) {
      if (!/^chunks\/[\w~-]+\.css$/.test(name)) continue;
      const css = join(previous, "static", name);
      if (!lstatSync(css, { throwIfNoEntry: false })?.isFile()) continue;
      for (const [, font] of readFileSync(css, "utf8").matchAll(
        /(?:\.\.|\/_next\/static)\/(media\/[\w~.-]+\.woff2?)\b/g,
      ))
        names.add(font);
    }
  return names;
}

function ownedDirectory(path) {
  return (
    lstatSync(path, { throwIfNoEntry: false })?.isDirectory() &&
    realpathSync.native(path) === path
  );
}

function managedRelease(path) {
  if (
    !releaseName.test(path.slice(path.lastIndexOf(sep) + 1)) ||
    !ownedDirectory(path)
  )
    return false;
  try {
    for (const file of [
      "BUILD_ID",
      "routes-manifest.json",
      "sw.js",
      "required-server-files.json",
    ]) {
      if (!lstatSync(join(path, file)).isFile()) return false;
    }
    return (
      JSON.parse(readFileSync(join(path, "required-server-files.json"), "utf8"))
        .config?.distDir === ".next-candidate"
    );
  } catch {
    return false;
  }
}

// The live pointer, rollback target and any newer, uninstalled candidate
// always win. Nothing outside the launcher's timestamped output is eligible.
export async function pruneReleases(root, { dryRun = false, keep = [] } = {}) {
  const result = { eligible: 0, removed: 0, failed: 0 };
  const active = activeReleaseDirectory(root);
  const app = realpathSync.native(resolve(root, "apps/web"));
  const releases = join(app, ".next-releases");
  if (
    active === ".next" ||
    !ownedDirectory(releases) ||
    !managedRelease(resolve(app, active))
  )
    return result;
  const previousFile = join(root, ".context/previous-web-build.json");
  const retained = new Set(keep);
  if (existsSync(previousFile)) {
    retained.add(
      validateReleaseDirectory(
        JSON.parse(readFileSync(previousFile, "utf8")).directory,
      ),
    );
  }
  const older = readdirSync(releases)
    .filter(
      (name) => releaseName.test(name) && `.next-releases/${name}` < active,
    )
    .sort()
    .reverse();
  if (!retained.size) {
    const fallback = older.find((name) =>
      managedRelease(resolve(releases, name)),
    );
    if (fallback) retained.add(`.next-releases/${fallback}`);
  }
  for (const name of older) {
    const path = resolve(releases, name);
    if (
      retained.has(`.next-releases/${name}`) ||
      dirname(path) !== releases ||
      !managedRelease(path)
    )
      continue;
    result.eligible++;
    if (dryRun) continue;
    if (activeReleaseDirectory(root) !== active) break;
    try {
      // rm unlinks Next's node_modules junctions without traversing them.
      await rm(path, { recursive: true, maxRetries: 2, retryDelay: 100 });
      result.removed++;
    } catch (error) {
      result.failed++;
      console.warn("Kept a busy release", name, error.code);
    }
  }
  return result;
}
