"use client";
import { useSyncExternalStore } from "react";

function subscribePlatform() {
  return () => {};
}

// Old APKs only have the LAN workspace and must not navigate into the
// loopback desktop terminal.
export function usePhoneAgents() {
  return useSyncExternalStore(
    subscribePlatform,
    () => navigator.userAgent.includes("1a2o-PhoneAgents/1"),
    () => false,
  );
}

export function useAndroidApp() {
  return useSyncExternalStore(
    subscribePlatform,
    () => /1a2o-Android\//.test(navigator.userAgent),
    () => false,
  );
}
