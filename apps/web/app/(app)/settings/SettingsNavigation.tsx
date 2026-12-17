"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useOpenSettings } from "@/hooks/useOpenSettings";
import { getInboxZeroDesktopApp } from "@/utils/desktop-app";

export function SettingsNavigation() {
  const openSettings = useOpenSettings();
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams();
  useEffect(
    () => getInboxZeroDesktopApp()?.onOpenSettings?.(openSettings),
    [openSettings],
  );
  useEffect(() => {
    if (query.get("settings") !== "open") return;
    const params = new URLSearchParams(query);
    params.delete("settings");
    router.replace(
      `/settings${params.size ? "?" + params : ""}${window.location.hash}`,
      { scroll: false },
    );
  }, [pathname, query, router]);
  return null;
}
