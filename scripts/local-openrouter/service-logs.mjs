import { closeSync, lstatSync, openSync, renameSync } from "node:fs";
import { join } from "node:path";

// Only rotate at process launch. A service keeps its own descriptor for
// its whole lifetime, including the overlap during an update.
export function openServiceLog(directory, name, limit = 8 * 1024 * 1024) {
  if (!/^[a-z-]+(?:\.err)?\.log$/.test(name))
    throw new Error("Invalid service log");
  const path = join(directory, name);
  const current = lstatSync(path, { throwIfNoEntry: false });
  if (current && !current.isFile())
    throw new Error("Expected a regular log file");
  if (current?.size >= limit) {
    try {
      const first = `${path}.1`,
        second = `${path}.2`;
      const prior = lstatSync(first, { throwIfNoEntry: false });
      if (prior?.isFile()) renameSync(first, second);
      if (!prior || prior.isFile()) renameSync(path, first);
    } catch (error) {
      // An attached Windows application may still have the old file open.
      if (!["EBUSY", "EACCES", "EPERM"].includes(error.code)) throw error;
    }
  }
  return openSync(path, "a");
}

export function openServiceLogs(directory, service) {
  const output = openServiceLog(directory, `${service}.log`);
  try {
    const error = openServiceLog(directory, `${service}.err.log`);
    return [output, error];
  } catch (error) {
    closeSync(output);
    throw error;
  }
}
