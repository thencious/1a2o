import { useEffect, useRef, useState, type ReactElement } from "react";

const holdMs = 500;
const slowClickMs = 420;
const expiresMs = 2000;

// Shared by the desktop panel, Home and the standalone Android editor.
export function AgentTitle({
  title,
  onRename,
  onFinish,
  decorate,
}: {
  title: string;
  onRename?: (name: string) => void;
  onFinish?: () => void;
  decorate?: (label: ReactElement) => ReactElement;
}) {
  const [original, edit] = useState<string>();
  const gesture = useRef<AbortController | null>(null);
  const firstClick = useRef<number | null>(null);
  const touch = useRef(false);
  useEffect(() => () => gesture.current?.abort(), []);

  if (original !== undefined) {
    return (
      <input
        data-agent-title-editor=""
        aria-label="Rename agent"
        autoComplete="off"
        enterKeyHint="done"
        maxLength={200}
        defaultValue={original}
        ref={selectTitle}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing) return;
          if (event.key !== "Enter" && event.key !== "Escape") return;
          event.preventDefault();
          if (event.key === "Escape") event.currentTarget.value = original;
          event.currentTarget.blur();
          onFinish?.();
        }}
        onBlur={(event) => {
          const name = event.currentTarget.value.trim();
          edit(undefined);
          if (name && name !== original.trim() && name !== title.trim())
            onRename?.(name);
        }}
      />
    );
  }

  const label = (
    <button
      type="button"
      data-agent-title=""
      aria-label={onRename ? `Rename agent ${title}` : undefined}
      onPointerDown={(event) => {
        touch.current = event.pointerType !== "mouse";
        if (!onRename || !touch.current) return;
        gesture.current?.abort();
        if (!event.isPrimary || event.button !== 0) return;
        const { clientX, clientY, pointerId } = event;
        const controller = new AbortController();
        gesture.current = controller;
        const options = { capture: true, signal: controller.signal };
        const cancel = () => controller.abort();
        const timer = setTimeout(() => {
          cancel();
          edit(title);
        }, holdMs);
        controller.signal.onabort = () => clearTimeout(timer);
        window.addEventListener(
          "pointermove",
          (move) => {
            if (
              move.pointerId === pointerId &&
              Math.hypot(move.clientX - clientX, move.clientY - clientY) > 8
            )
              cancel();
          },
          options,
        );
        for (const type of [
          "pointerup",
          "pointercancel",
          "pointerdown",
          "dragstart",
        ])
          window.addEventListener(type, cancel, options);
        window.addEventListener("blur", cancel, { signal: controller.signal });
      }}
      onContextMenu={(event) => {
        if (touch.current) event.preventDefault();
      }}
      onClick={(event) => {
        const first = firstClick.current;
        gesture.current?.abort();
        // Leave the system's actual double-click to the header's expand action.
        if (!onRename || event.detail > 1 || (touch.current && event.detail))
          return;
        const gap = event.timeStamp - (first ?? 0);
        if (
          event.detail === 0 ||
          (first !== null && gap >= slowClickMs && gap <= expiresMs)
        ) {
          event.stopPropagation();
          edit(title);
          return;
        }
        const controller = new AbortController();
        gesture.current = controller;
        firstClick.current = event.timeStamp;
        const cancel = () => controller.abort();
        const timer = setTimeout(cancel, expiresMs);
        controller.signal.onabort = () => {
          firstClick.current = null;
          clearTimeout(timer);
        };
        const options = { capture: true, signal: controller.signal };
        const button = event.currentTarget;
        window.addEventListener(
          "pointerdown",
          (down) => {
            if (down.target !== button || down.button !== 0) cancel();
          },
          options,
        );
        window.addEventListener("keydown", cancel, options);
        window.addEventListener("dragstart", cancel, options);
        window.addEventListener("blur", cancel, { signal: controller.signal });
      }}
    >
      {title}
    </button>
  );
  return decorate ? decorate(label) : label;
}

function selectTitle(input: HTMLInputElement | null) {
  input?.focus({ preventScroll: true });
  input?.select();
}
