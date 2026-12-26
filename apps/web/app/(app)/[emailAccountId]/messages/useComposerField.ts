"use client";

import { useCallback, useState, type SetStateAction } from "react";
import useSWR from "swr";

// Both views can stay mounted under React Activity. Keep one current value
// per conversation in the same client cache as the history and outbox.
// Files and quoted messages stay in memory, never in browser storage.
export function useComposerField<T>(
  scope: string,
  field: "text" | "literal" | "via" | "attachments" | "reply" | "mentions",
  initial: T | (() => T),
) {
  const [fallback] = useState<T>(initial);
  const { data, mutate } = useSWR<T>(["message-composer", scope, field], {
    fetcher: undefined,
    fallbackData: fallback,
  });
  const set = useCallback(
    (next: SetStateAction<T>) => {
      mutate(
        (current) =>
          typeof next === "function"
            ? (next as (previous: T) => T)(
                current === undefined ? fallback : current,
              )
            : next,
        { revalidate: false },
      );
    },
    [fallback, mutate],
  );
  return [data === undefined ? fallback : data, set] as const;
}
