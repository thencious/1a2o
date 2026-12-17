import {existsSync,readFileSync,writeFileSync,renameSync,unlinkSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {resolve} from "node:path";
import {createServer} from "node:net";

export function validateReleaseDirectory(directory) {
  if (directory !== ".next" && !/^\.next-releases\/[a-zA-Z0-9_-]+$/.test(directory)) throw new Error("Invalid local release directory");
  return directory;
}

export function activeReleaseDirectory(root) {
  const file=resolve(root,".context/active-web-build.json");
  return existsSync(file) ? validateReleaseDirectory(JSON.parse(readFileSync(file,"utf8")).directory) : ".next";
}

export async function switchRelease({previous,candidate,checkCandidate,stopWeb,writeActive,installAssets,restoreAssets,startWeb}) {
  validateReleaseDirectory(previous);validateReleaseDirectory(candidate);
  await checkCandidate(candidate);
  await stopWeb();
  try {
    await writeActive(candidate);
    await installAssets();
    await startWeb();
  } catch (error) {
    await stopWeb();
    await writeActive(previous);
    await restoreAssets();
    await startWeb();
    throw error;
  }
}

export async function availableProbePort() {
  const server=createServer();
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const address=server.address();
  const port=address.port;
  await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  return port;
}

// A Windows reader can briefly deny replacement of the status file while
// the desktop is polling it. Keep progress writes ordered in this CLI.
export function writeReleaseFile(file, value, replace = renameSync, attempts = 8) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temporary, value, {flag: "wx"});
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        replace(temporary, file);
        return;
      } catch (error) {
        if (attempt + 1 >= attempts || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(20 * 2 ** attempt, 250));
      }
    }
  } catch (error) {
    try { unlinkSync(temporary); } catch { /* Preserve the replacement error. */ }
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
    console.warn(`Release ${state.phase}, unable to save final status: ${error.message}`);
  }
}
