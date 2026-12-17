import { useEffect, useRef } from "react";
import type { ScheduleStep } from "./agent-schedules";

// Listen on the owning editor, never on the window. Native non-passive wheel
// handling keeps the scroll position fixed over a model or thinking control.
export function useScheduleControls<T extends HTMLElement>(
  step: (event: ScheduleStep) => void,
) {
  const ref = useRef<T>(null);
  const handle = useRef(step);
  handle.current = step;

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    function key(event: KeyboardEvent) {
      if (
        event.isComposing ||
        !event.shiftKey ||
        event.altKey ||
        event.metaKey ||
        (event.key !== "ArrowUp" && event.key !== "ArrowDown")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      handle.current(event);
    }

    let lastField = "";
    let lastWheel = 0;
    let pixels = 0;
    function wheel(event: WheelEvent) {
      if (
        !event.deltaY ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const field = event.target.closest<HTMLElement>("[data-schedule-control]")
        ?.dataset.scheduleControl;
      if (!field) return;
      event.preventDefault();
      event.stopPropagation();
      // A touchpad emits many tiny deltas for a single notch.
      if (
        field !== lastField ||
        event.timeStamp - lastWheel > 200 ||
        pixels * event.deltaY < 0
      )
        pixels = 0;
      lastWheel = event.timeStamp;
      lastField = field;
      pixels += event.deltaMode === 0 ? event.deltaY : event.deltaY * 40;
      if (Math.abs(pixels) < 32) return;
      pixels = 0;
      handle.current({
        key: event.deltaY < 0 ? "ArrowUp" : "ArrowDown",
        shiftKey: true,
        ctrlKey: field === "model",
        isComposing: false,
        altKey: false,
        metaKey: false,
      });
    }

    node.addEventListener("keydown", key, true);
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      node.removeEventListener("keydown", key, true);
      node.removeEventListener("wheel", wheel);
    };
  }, []);
  return ref;
}
