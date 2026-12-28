"use client";

import { useSyncExternalStore } from "react";
import { useAndroidApp } from "@/hooks/useAndroidApp";

const narrowViewport = "(max-width: 1023px)";

function watchViewport(change: () => void) {
  const media = globalThis.matchMedia?.(narrowViewport);
  media?.addEventListener("change", change);
  return () => media?.removeEventListener("change", change);
}

/** Shared by the dock and compact workspace controls, including rotated phones. */
export function useMobileWorkspace() {
  const android = useAndroidApp();
  const narrow = useSyncExternalStore(
    watchViewport,
    () => globalThis.matchMedia?.(narrowViewport).matches ?? false,
    () => false,
  );
  return { mobile: android || narrow, android };
}
