// The Android shell consults the active pane before falling back to browser history.
export function handlePhoneBack(event: Event) {
  if (event.defaultPrevented) return;
  const visible = <T extends HTMLElement>(selector: string) =>
    Array.from(document.querySelectorAll<T>(selector)).findLast(
      (node) =>
        !node.closest('[data-workspace-active="false"], [inert], [hidden]') &&
        node.getClientRects().length > 0 &&
        getComputedStyle(node).visibility === "visible",
    );
  // Radix dismisses its top layer on Escape, respecting any unsaved changes guard.
  const layer = visible<HTMLElement>(
    ':is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"])[data-state="open"], dialog[open]',
  );
  if (layer) {
    event.preventDefault();
    layer.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    return;
  }
  const frame = visible<HTMLIFrameElement>("iframe[data-workspace-editor]");
  if (
    frame?.contentDocument &&
    !frame.contentWindow?.dispatchEvent(
      new Event("1a2o:back", { cancelable: true }),
    )
  ) {
    event.preventDefault();
    return;
  }
  const back = visible<HTMLButtonElement>("button[data-mobile-back]:enabled");
  if (back) {
    event.preventDefault();
    back.click();
  }
}
