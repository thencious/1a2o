"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

type Props = {
  next: string | number | null | undefined | false;
  onLoad: () => unknown;
  edge?: "top" | "bottom";
  busy?: boolean;
  eager?: boolean;
};

/** Place at the growing edge of a list. Use the actual cursor, even for an empty filtered page. */
export function ScrollPreload({
  next,
  onLoad,
  edge = "bottom",
  busy,
  eager,
}: Props) {
  const marker = useRef<HTMLSpanElement>(null);
  const state = useRef({ onLoad, busy, eager });
  const check = useRef<() => void>(() => {});
  const latency = useRef(700);
  useLayoutEffect(() => {
    state.current = { onLoad, busy, eager };
    check.current();
  }, [onLoad, busy, eager]);

  useEffect(() => {
    const node = marker.current;
    if (!node || next == null || next === false || next === "") return;
    const parents = scrollParents(node);
    let frame = 0;
    let timer = 0;
    let disposed = false;
    let pending = false;
    let attempts = 0;
    let lastDistance: number | undefined;
    let lastTime = 0;
    const schedule = () => {
      if (!disposed && !frame && !pending && !timer)
        frame = requestAnimationFrame(measure);
    };
    function measure(now: number) {
      frame = 0;
      if (
        !node ||
        state.current.busy ||
        document.hidden ||
        !node.getClientRects().length
      )
        return;
      const { top, bottom } = visibleBounds(parents);
      if (bottom <= top) return;
      const y = node.getBoundingClientRect().top;
      const distance = edge === "top" ? top - y : y - bottom;
      const elapsed = now - lastTime;
      const speed =
        lastDistance !== undefined && elapsed > 0 && elapsed < 220
          ? Math.max(0, (lastDistance - distance) / elapsed)
          : 0;
      lastDistance = distance;
      lastTime = now;
      const height = bottom - top;
      // Maintain a reading buffer. During a fling, allow up to five screens
      // so a slow provider can finish before the user catches up.
      const ahead = Math.max(
        540,
        height * 1.75,
        Math.min(height * 5, speed * latency.current),
      );
      if (!state.current.eager && distance > ahead) return;
      pending = true;
      const started = performance.now();
      Promise.resolve()
        .then(() => {
          if (!disposed) return state.current.onLoad();
        })
        .then(settled, settled);
      function settled() {
        if (disposed) return;
        pending = false;
        latency.current = Math.min(
          3000,
          Math.max(600, (performance.now() - started) * 1.5),
        );
        // Advancing the cursor cancels this timeout. A failed or unchanged
        // page gets bounded retries, including when the user is at the edge.
        const delay = [1500, 4500, 15_000][attempts++];
        if (delay !== undefined) {
          timer = window.setTimeout(() => {
            timer = 0;
            schedule();
          }, delay);
        } else {
          timer = -1;
        }
      }
    }
    function resume() {
      if (document.hidden) return;
      clearTimeout(timer);
      timer = 0;
      attempts = 0;
      schedule();
    }
    function onScroll() {
      if (timer === -1) resume();
      else schedule();
    }
    const resize = new ResizeObserver(schedule);
    if (node.parentElement) resize.observe(node.parentElement);
    for (const parent of parents) {
      resize.observe(parent);
      parent.addEventListener("scroll", onScroll, { passive: true });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    check.current = schedule;
    schedule();
    return () => {
      disposed = true;
      check.current = () => {};
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      resize.disconnect();
      for (const parent of parents)
        parent.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [next, edge]);

  if (next == null || next === false || next === "") return null;
  return (
    <span
      aria-hidden="true"
      ref={marker}
      style={{
        display: "block",
        height: 0,
        margin: 0,
        flexShrink: 0,
        overflowAnchor: "none",
      }}
    />
  );
}

function scrollParents(node: HTMLElement) {
  const parents: HTMLElement[] = [];
  for (
    let p = node.parentElement;
    p && p !== document.body;
    p = p.parentElement
  ) {
    if (/^(auto|scroll|overlay)$/.test(getComputedStyle(p).overflowY))
      parents.push(p);
  }
  return parents;
}

function visibleBounds(parents: HTMLElement[]) {
  let top = 0;
  let bottom = window.innerHeight;
  for (const parent of parents) {
    if (parent.scrollHeight <= parent.clientHeight) continue;
    const rect = parent.getBoundingClientRect();
    top = Math.max(top, rect.top);
    bottom = Math.min(bottom, rect.bottom);
  }
  return { top, bottom };
}
