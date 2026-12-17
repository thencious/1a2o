/** Share an identical lookup or conditional refresh only while it runs.
 * Include owner and revision in the key. Independent writes need runInSequence. */
export function shareInFlight<Args extends unknown[], Result>(
  load: (...args: Args) => Promise<Result>,
  keyFor: (...args: Args) => string,
) {
  const active = new Map<string, Promise<Result>>();
  return (...args: Args): Promise<Result> => {
    const key = keyFor(...args);
    const pending = active.get(key);
    if (pending) return pending;
    const job = load(...args).finally(() => active.delete(key));
    active.set(key, job);
    return job;
  };
}
