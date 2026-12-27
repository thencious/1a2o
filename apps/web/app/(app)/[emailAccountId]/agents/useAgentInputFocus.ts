import { useEffect, useRef } from "react";
import type { AgentEditor } from "@/hooks/useWorkspaceViewDefaults";

const button = 'button:not([data-agent-title]),[role="button"]';
// Rendered artifacts can have their own textareas inside the same panel.
const promptInput = "textarea[data-agent-input]:enabled";

function visible(element: HTMLElement | null): element is HTMLElement {
  return !!element?.getClientRects().length;
}

// The CLI and Chat editor stay mounted together. Keep the panel identity,
// not the textarea, so changing editor or reconnecting can replace the input.
export function useAgentInputFocus(touch = false) {
  const ref = useRef<HTMLElement>(null);
  const selection = useRef<{ id: string; mode?: AgentEditor } | null>(null);
  const onPickerClose = useRef<(event: Event) => void>(null);
  useEffect(() => {
    const workspace = ref.current;
    if (!workspace || touch) return;
    let panel: HTMLElement | null = null;
    let tabbing = false;
    let frame = 0;
    let observer: MutationObserver | undefined;

    let requested: AgentEditor | undefined;
    function restore() {
      if (!workspace || tabbing || !visible(workspace)) return;
      const active = document.activeElement;
      // A dialog, search, scheduler prompt or another app tab owns its focus.
      if (
        active &&
        active !== document.body &&
        !(workspace.contains(active) && active.closest(button))
      )
        return;
      const editor = requested
        ? `[data-agent-editor="${requested}"]`
        : "[data-agent-editor]";
      const input = visible(panel)
        ? panel.querySelector<HTMLTextAreaElement>(
            `${editor}:not([hidden]) ${promptInput}`,
          )
        : null;
      if (visible(input)) {
        input.focus({ preventScroll: true });
        return input;
      }
      if (active instanceof HTMLElement && active !== document.body)
        active.blur();
    }

    const afterClick = (event: MouseEvent) => {
      const control =
        event.target instanceof Element && event.target.closest(button);
      if (!control) return;
      tabbing = false;
      const pane = control.closest<HTMLElement>("[data-agent-panel]");
      const switching = control.hasAttribute("data-editor-switch");
      if (switching || !visible(panel)) panel = pane ?? panel;
      if (
        switching &&
        document.activeElement instanceof HTMLElement &&
        document.activeElement.closest("[data-agent-editor]")
      ) {
        document.activeElement.blur();
      }
      scheduleFocus(switching);
    };

    onPickerClose.current = (event) => {
      const choice = selection.current;
      selection.current = null;
      if (!choice) return;
      const target = workspace.querySelector<HTMLElement>(
        `[data-agent-panel="${CSS.escape(choice.id)}"]`,
      );
      if (!target) return;
      event.preventDefault();
      panel = target;
      tabbing = false;
      requested = choice.mode;
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
      scheduleFocus(true);
    };

    function scheduleFocus(waitForEditor: boolean) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (
          restore() ||
          !waitForEditor ||
          !panel ||
          document.activeElement !== document.body
        )
          return;
        // The chat composer is lazy loaded and disabled until its draft is ready.
        observer?.disconnect();
        observer = new MutationObserver(restore);
        observer.observe(panel, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["disabled", "hidden"],
        });
      });
    }

    const onFocus = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.matches(promptInput) && target.closest("[data-agent-panel]")) {
        requested = undefined;
        panel = target.closest<HTMLElement>("[data-agent-panel]");
        observer?.disconnect();
      } else if (target.closest(button) && !tabbing) {
        // Popover libraries restore their trigger on close, even for mouse clicks.
        queueMicrotask(restore);
      }
    };

    const onPointer = () => {
      requested = undefined;
      tabbing = false;
      observer?.disconnect();
    };
    const onMouse = (event: MouseEvent) => {
      if (
        event.button === 0 &&
        event.target instanceof Element &&
        event.target.closest(button) &&
        (workspace.contains(event.target) ||
          event.target.closest("[data-agent-options]"))
      ) {
        event.preventDefault();
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        tabbing = true;
        return;
      }
      if (["Control", "Shift", "Meta", "Alt"].includes(event.key)) return;
      const activate = tabbing && event.key === "Enter";
      tabbing = false;
      if (
        activate ||
        !(event.target instanceof Element) ||
        !workspace.contains(event.target) ||
        !event.target.closest(button) ||
        event.isComposing
      )
        return;
      const input = restore();
      if (!input) {
        if (event.key === "Enter" || event.key === " ") event.preventDefault();
        return;
      }
      // Printable input follows focus at keypress. Forward editor shortcuts
      // that are handled at keydown, before the browser activates the button.
      event.stopPropagation();
      if (event.key.length > 1) {
        event.preventDefault();
        input.dispatchEvent(new KeyboardEvent("keydown", event));
      }
    };

    const keepTabLocal = (event: KeyboardEvent) => {
      if (
        event.key === "Tab" &&
        event.target instanceof Element &&
        event.target.closest(button)
      )
        event.stopPropagation();
    };
    const listeners = new AbortController();
    const capture = { capture: true, signal: listeners.signal };
    document.addEventListener("keydown", onKey, capture);
    document.addEventListener("pointerdown", onPointer, capture);
    workspace.addEventListener("keydown", keepTabLocal, {
      signal: listeners.signal,
    });
    document.addEventListener("mousedown", onMouse, capture);
    workspace.addEventListener("focusin", onFocus, capture);
    workspace.addEventListener("click", afterClick, capture);
    return () => {
      onPickerClose.current = null;
      listeners.abort();
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [touch]);
  return {
    workspace: ref,
    selection,
    onPickerClose: (event: Event) => onPickerClose.current?.(event),
  };
}
