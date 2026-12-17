export function runInSequence<T>(
  file: string,
  work: () => Promise<T>,
): Promise<T>;
export function readText(file: string): Promise<string>;
export function fileRevision(file: string): Promise<string | null>;
export function atomicWrite(
  file: string,
  value: string | Uint8Array,
): Promise<void>;
export function readJson<T = unknown>(file: string, fallback?: T): Promise<T>;
export function withFileLock<T>(
  file: string,
  operation: () => Promise<T>,
): Promise<T>;
export function withLockFile<T>(
  path: string,
  operation: () => Promise<T>,
  options?: {
    waitMs?: number;
    pollMs?: number;
    busyMessage?: string;
  },
): Promise<T>;
