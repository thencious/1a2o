import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";

// Capture just before committing the page. The user can keep scrolling while
// the request is in flight, and live messages can arrive at the opposite edge.
export function usePrependAnchor(
  container: RefObject<HTMLElement | null>,
  selector: string,
) {
  const anchor = useRef<{ element: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    const box = container.current;
    const saved = anchor.current;
    anchor.current = null;
    if (box && saved && box.contains(saved.element)) {
      const delta = saved.element.getBoundingClientRect().top - saved.top;
      if (delta) box.scrollTop += delta;
    }
  });
  return useCallback(() => {
    const box = container.current;
    if (!box?.clientHeight) return;
    const top = box.getBoundingClientRect().top;
    for (const element of box.querySelectorAll<HTMLElement>(selector)) {
      const rect = element.getBoundingClientRect();
      if (rect.bottom > top) {
        anchor.current = { element, top: rect.top };
        break;
      }
    }
  }, [container, selector]);
}
