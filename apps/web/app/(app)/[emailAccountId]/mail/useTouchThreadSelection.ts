import { useEffect, useRef, type HTMLAttributes } from "react";

/** One hold gesture per list, independent of the number of mounted rows. */
export function useTouchThreadSelection() {
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<{ x: number; y: number; held: boolean } | null>(null);

  function cancelHold() {
    if (pending.current !== null) clearTimeout(pending.current);
    pending.current = null;
  }

  useEffect(
    () => () => {
      if (pending.current !== null) clearTimeout(pending.current);
    },
    [],
  );

  return function touchRow(
    toggle: () => void,
    selecting: boolean,
  ): HTMLAttributes<HTMLDivElement> {
    return {
      onTouchStart(event) {
        cancelHold();
        origin.current = null;
        if (
          event.touches.length !== 1 ||
          (event.target as Element).closest("button, a, input, [role=checkbox]")
        )
          return;
        const el = event.currentTarget;
        const { clientX: x, clientY: y } = event.touches[0];
        const touch = { x, y, held: false };
        origin.current = touch;
        pending.current = setTimeout(() => {
          pending.current = null;
          if (!el.isConnected) return;
          touch.held = true;
          toggle();
        }, 450);
      },
      onTouchMove(event) {
        const start = origin.current;
        const point = event.touches[0];
        if (
          start &&
          (!point ||
            Math.hypot(point.clientX - start.x, point.clientY - start.y) > 10)
        )
          cancelHold();
      },
      onTouchEnd: cancelHold,
      onTouchCancel() {
        cancelHold();
        origin.current = null;
      },
      onContextMenu(event) {
        if (pending.current !== null || origin.current?.held)
          event.preventDefault();
      },
      onClickCapture(event) {
        const touch = origin.current;
        origin.current = null;
        if (!touch || (!selecting && !touch.held) || event.detail === 0) return;
        event.preventDefault();
        event.stopPropagation();
        if (!touch.held) toggle();
      },
    };
  };
}
