import { withLockFile } from "../../apps/web/utils/storage/files.mjs";

// Service startup and the actual release handoff are mutually exclusive.
// Compilation uses its own lock so launching never waits for the build.
export function withServiceLock(path, operation, { waitMs = 150_000 } = {}) {
  return withLockFile(path, operation, {
    waitMs,
    pollMs: 150,
    busyMessage: waitMs
      ? "A service operation is still running. Check the startup logs."
      : "Another local update is already running.",
  });
}
