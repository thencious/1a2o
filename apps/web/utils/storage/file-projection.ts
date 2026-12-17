import { fileRevision } from "@/utils/storage/files.mjs";

/** Cache only a derived index for the most recent owner. Atomic renames,
 * including writes by another process, invalidate it before the next read. */
export function fileProjection<T>(load: (owner: string) => Promise<T>) {
  let last: { key: string; value: Promise<T>; expires: number } | undefined;
  return async (owner: string, files: string[]) => {
    const versions = await Promise.all(files.map(fileRevision)).catch(
      () => null,
    );
    if (!versions?.some(Boolean)) {
      last = undefined;
      return load(owner);
    }
    const key = JSON.stringify([owner, versions]);
    if (last?.key === key && last.expires > Date.now()) return last.value;
    const value = load(owner);
    // Also give partial data from a temporarily unavailable source a short lifetime.
    last = { key, value, expires: Date.now() + 60_000 };
    try {
      return await value;
    } catch (error) {
      if (last?.value === value) last = undefined;
      throw error;
    }
  };
}
