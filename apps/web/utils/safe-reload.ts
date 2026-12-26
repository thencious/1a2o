import { toast } from "sonner";

const openComposers = new Set<symbol>();
let offered = false;

// An update can be installed in the background, but only an explicit reload
// may replace a live document. Hidden workspaces can still have unsaved input.
export function offerWorkspaceReload(
  reason: "update" | "failed-action" = "update",
) {
  if (offered && reason === "update") return;
  offered = true;
  const failed = reason === "failed-action";
  const notify = failed ? toast.error : toast.info;
  notify(
    failed
      ? "An update is available. Reload and try the action again."
      : "1a2o update ready",
    {
      id: "workspace-update",
      position: "bottom-right",
      action: { label: "Reload", onClick: () => window.location.reload() },
    },
  );
}

// Every compose surface uses ComposeEmailFormLazy, including inline replies and drafts.
export function registerOpenComposer() {
  const composer = Symbol("composer");
  openComposers.add(composer);
  return () => {
    openComposers.delete(composer);
  };
}

export function isSafeToReload() {
  if (openComposers.size) return false;
  const element = document.activeElement;
  if (!(element instanceof HTMLElement)) return true;
  return !(
    element.isContentEditable ||
    element instanceof HTMLIFrameElement ||
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement &&
      !["button", "checkbox", "radio", "submit", "reset"].includes(
        element.type,
      ))
  );
}

// Activate a waiting service worker only when the window is safely in the
// background. A page being unloaded can also become hidden after pagehide.
export function activateWhenIdle(activate: () => void) {
  let unloading = false;
  const onHide = () => {
    unloading = true;
  };
  const onShow = () => {
    unloading = false;
  };
  const dispose = () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("pagehide", onHide);
    window.removeEventListener("pageshow", onShow);
  };
  function onVisibilityChange() {
    if (unloading || document.visibilityState !== "hidden" || !isSafeToReload())
      return;
    dispose();
    activate();
  }
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);
  return dispose;
}
