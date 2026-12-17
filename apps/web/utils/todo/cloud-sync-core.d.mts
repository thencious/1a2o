export function localKey(env?: NodeJS.ProcessEnv): Buffer;
export function seal(value: string, key: Buffer, prefix?: string): string;
export function unseal(value: string, key: Buffer, prefix?: string): string;

export function packCloudState(state: unknown, key: Buffer): string;
export function unpackCloudState<T = unknown>(payload: string, key: Buffer): T;
