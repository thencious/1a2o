export function uncachedJsonReader(failureMessage: string, timeoutMs?: number) {
  return async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
    const response = await fetch(url, {
      cache: "no-store",
      signal:
        signal ?? (timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || failureMessage);
    return data;
  };
}
