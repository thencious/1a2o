export function uncachedJsonReader(failureMessage: string) {
  return async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
    const response = await fetch(url, { cache: "no-store", signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || failureMessage);
    return data;
  };
}
