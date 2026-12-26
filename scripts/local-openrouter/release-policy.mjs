import {
  lstatSync,
  readdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { createServer } from "node:net";

export function validateReleaseDirectory(directory) {
  if (
    directory !== ".next" &&
    !/^\.next-releases\/[a-zA-Z0-9_-]+$/.test(directory)
  )
    throw new Error("Invalid local release directory");
  return directory;
}

// Recursive readdir follows some Windows junctions, including Next's
// external packages. Only walk regular files owned by this release.
export function* releaseFiles(root) {
  if (!lstatSync(root).isDirectory())
    throw new Error("Invalid release directory");
  const queue = [root];
  for (const folder of queue) {
    for (const name of readdirSync(folder)) {
      const file = join(folder, name);
      const info = lstatSync(file);
      if (info.isDirectory()) queue.push(file);
      else if (info.isFile()) yield { name, folder, file, bytes: info.size };
    }
  }
}

export function activeReleaseDirectory(root) {
  const file = resolve(root, ".context/active-web-build.json");
  return existsSync(file)
    ? validateReleaseDirectory(JSON.parse(readFileSync(file, "utf8")).directory)
    : ".next";
}

export async function switchRelease({
  previous,
  candidate,
  checkCandidate,
  stopWeb,
  writeActive,
  installAssets,
  restoreAssets,
  startWeb,
}) {
  validateReleaseDirectory(previous);
  validateReleaseDirectory(candidate);
  await checkCandidate(candidate);
  await stopWeb();
  try {
    await writeActive(candidate);
    await installAssets();
    await startWeb(candidate);
  } catch (error) {
    // Even if another application bound the port during the handoff,
    // restore both files so the next launch still selects the working build.
    const failures = [];
    for (const restore of [
      stopWeb,
      () => writeActive(previous),
      restoreAssets,
    ]) {
      try {
        await restore();
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (!failures.length) {
      try {
        await startWeb(previous);
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (failures.length)
      throw new AggregateError(
        [error, ...failures],
        "Activation failed and rollback could not restart the previous release. Check the web logs.",
      );
    throw error;
  }
}

export async function availableProbePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = address.port;
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

// The compiler or a Windows scanner can hold the freshly emitted server
// directory open. Retry only sharing errors, before switching the live build.
export function renameReleaseEntry(
  source,
  target,
  replace = renameSync,
  attempts = 24,
) {
  for (let attempt = 0; ; attempt++) {
    try {
      replace(source, target);
      return;
    } catch (error) {
      if (
        attempt + 1 >= attempts ||
        !["EPERM", "EBUSY", "EACCES"].includes(error.code)
      )
        throw error;
      Atomics.wait(
        new Int32Array(new SharedArrayBuffer(4)),
        0,
        0,
        Math.min(20 * 2 ** attempt, 250),
      );
    }
  }
}

// A Windows reader can briefly deny replacement of the status file while
// the desktop is polling it. Keep progress writes ordered in this CLI.
export function writeReleaseFile(
  file,
  value,
  replace = renameSync,
  attempts = 8,
) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temporary, value, { flag: "wx" });
  try {
    renameReleaseEntry(temporary, file, replace, attempts);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      /* Preserve the replacement error. */
    }
    throw error;
  }
}

// Windows can hold the progress file open for several seconds as the desktop
// reloads. The last status has no later sample to replace a missed write.
export function writeReleaseStatus(file, state, replace = renameSync) {
  const final = state.phase === "ready" || state.phase === "failed";
  try {
    writeReleaseFile(file, JSON.stringify(state), replace, final ? 44 : 8);
  } catch (error) {
    if (!final) throw error;
    // The caller has already verified or rolled back the release. Preserve
    // that outcome and keep the original failure visible in the build log.
    console.warn(
      `Release ${state.phase}, unable to save final status: ${error.message}`,
    );
  }
}
