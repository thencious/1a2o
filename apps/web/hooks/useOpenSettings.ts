import { useCallback } from "react";
import { useRouter } from "next/navigation";

import {
  useRevealWorkspace,
  useWorkspaceHref,
} from "@/components/WorkspaceRetention";

export function useOpenSettings() {
  const router = useRouter();
  const remembered = useWorkspaceHref("/settings");
  const section = new URL(remembered, "http://localhost").searchParams.get(
    "section",
  );
  const href = section
    ? "/settings?section=" + encodeURIComponent(section)
    : "/settings";
  const reveal = useRevealWorkspace();
  return useCallback(() => {
    reveal?.(href);
    router.push(href);
  }, [href, reveal, router]);
}
