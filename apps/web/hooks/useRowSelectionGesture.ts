import { useEffect, useState, type HTMLAttributes } from "react";
import { createRowGesture } from "@/public/open-todo-zero/workspace-input.mjs";

/** Holding a selectable row takes precedence over a parent context menu. */
export function useRowSelectionGesture() {
  const [gesture] = useState(createRowGesture);
  useEffect(() => gesture.cancel, [gesture]);

  return function rowGesture(
    toggle: () => void,
    selecting: boolean,
    onContext?: () => void,
  ): HTMLAttributes<HTMLElement> {
    return {
      onPointerDown(event) {
        if (event.pointerType === "touch") event.stopPropagation();
        else gesture.cancel();
      },
      onTouchStart: (event) => gesture.start(event, toggle),
      onTouchMove: gesture.move,
      onTouchEnd: gesture.end,
      onTouchCancel: gesture.cancel,
      onContextMenu(event) {
        if (!gesture.context(event)) onContext?.();
      },
      onClickCapture(event) {
        gesture.click(event, selecting, toggle);
      },
    };
  };
}
