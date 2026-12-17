"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAttention } from "@/hooks/useAttention";
import {
  clearTabAttentionAction,
  acknowledgeDesktopActivationAction,
} from "@/utils/actions/attention";
import { attentionTabs, type AttentionTab } from "@/utils/attention/types";

export function AttentionRuntime() {
  const { data, mutate } = useAttention({ poll: true });
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => whenFocused(() => mutate(), false), [mutate]);

  const activationId = data?.enabled ? data.activation?.id : undefined;
  const activationPath = data?.activation?.path;
  useEffect(() => {
    if (!activationId || !activationPath) return;
    return whenFocused(async () => {
      const result = await acknowledgeDesktopActivationAction({
        id: activationId,
      });
      if (result?.data?.claimed) {
        const current = window.location.pathname + window.location.search;
        if (current !== activationPath) router.push(activationPath);
      }
      await mutate();
    });
  }, [activationId, activationPath, router, mutate]);

  const section = pathname.split("/")[2] as AttentionTab;
  const pending =
    data?.enabled && attentionTabs.includes(section) && data.counts[section];
  const through = pending ? data.through : undefined;
  useEffect(() => {
    if (through === undefined) return;
    return whenFocused(async () => {
      await clearTabAttentionAction({ tab: section, through });
      await mutate();
    });
  }, [section, through, mutate]);
  return null;
}

// Keep retrying pending acknowledgements even when the next snapshot is
// identical. Idle windows only need the normal polling and focus refresh.
function whenFocused(work: () => Promise<unknown>, pending = true) {
  let busy = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout>;
  const run = async () => {
    if (
      disposed ||
      busy ||
      document.visibilityState !== "visible" ||
      !document.hasFocus()
    )
      return;
    clearTimeout(timer);
    busy = true;
    try {
      await work();
    } catch {
      // A temporary service outage leaves the event available for retry.
    } finally {
      busy = false;
      if (pending && !disposed) timer = setTimeout(run, 3000);
    }
  };
  if (pending) run();
  window.addEventListener("focus", run);
  document.addEventListener("visibilitychange", run);
  return () => {
    disposed = true;
    clearTimeout(timer);
    window.removeEventListener("focus", run);
    document.removeEventListener("visibilitychange", run);
  };
}
