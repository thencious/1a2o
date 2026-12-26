"use client";

import { Quote } from "lucide-react";
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import styles from "./codex-composer.module.css";

export function TranscriptQuote({
  transcript,
  onQuote,
}: {
  transcript: RefObject<HTMLDivElement | null>;
  onQuote: (text: string) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [highlight, setHighlight] = useState<{
    box: HTMLDivElement;
    range: Range;
    text: string;
  } | null>(null);

  useEffect(() => {
    const box = transcript.current;
    if (!box) return;
    const doc = box.ownerDocument;
    let dragging = false;
    const update = () => {
      if (dragging) return;
      const selection = doc.getSelection();
      if (
        !selection?.rangeCount ||
        selection.isCollapsed ||
        !box.contains(selection.anchorNode) ||
        !box.contains(selection.focusNode)
      ) {
        setHighlight(null);
        return;
      }
      const range = selection.getRangeAt(0);
      const text = range.collapsed ? "" : selection.toString().slice(0, 16_000);
      setHighlight(text.trim() ? { box, range, text } : null);
    };
    const start = (event: PointerEvent) => {
      if (button.current?.contains(event.target as Node)) return;
      dragging = box.contains(event.target as Node);
      setHighlight(null);
    };
    const finish = () => {
      if (!dragging) return;
      dragging = false;
      update();
    };
    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    doc.addEventListener("pointerdown", start, options);
    doc.addEventListener("pointerup", finish, options);
    doc.addEventListener("pointercancel", finish, options);
    doc.addEventListener("selectionchange", update, options);
    update();
    return () => listeners.abort();
  }, [transcript]);

  useLayoutEffect(() => {
    const trigger = button.current;
    if (!highlight || !trigger) return;
    const { box, range } = highlight;
    const doc = box.ownerDocument;
    const position = () => {
      if (range.collapsed || !box.contains(range.commonAncestorContainer)) {
        setHighlight(null);
        return;
      }
      placeQuote(trigger, box, range);
    };
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      doc.getSelection()?.removeAllRanges();
      setHighlight(null);
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(box);
    const content = box.querySelector("[data-agent-transcript]");
    if (content) observer.observe(content);
    box.addEventListener("scroll", position, true);
    doc.addEventListener("keydown", dismiss, true);
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", position, true);
      doc.removeEventListener("keydown", dismiss, true);
    };
  }, [highlight]);

  if (!highlight) return null;
  return createPortal(
    <button
      ref={button}
      className={styles.quote}
      type="button"
      aria-label="Quote selection"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        highlight.box.ownerDocument.getSelection()?.removeAllRanges();
        setHighlight(null);
        onQuote(highlight.text);
      }}
    >
      <Quote size={12} /> Quote
    </button>,
    highlight.box,
  );
}

function placeQuote(
  trigger: HTMLButtonElement,
  box: HTMLElement,
  range: Range,
) {
  // Measure the final text fragment, since the widest line can end far
  // beyond the actual highlight when the selection wraps.
  const line = Array.from(range.getClientRects()).findLast(
    (r) => r.width && r.height,
  );
  const bounds = box.getBoundingClientRect();
  if (
    !line ||
    line.bottom <= bounds.top ||
    line.top >= bounds.bottom ||
    line.right <= bounds.left ||
    line.right > bounds.right
  ) {
    trigger.style.visibility = "hidden";
    trigger.style.left = "0";
    trigger.style.top = "0";
    return;
  }
  const gap = 4;
  const maxX = box.clientWidth - trigger.offsetWidth - gap;
  const maxY = box.clientHeight - trigger.offsetHeight - gap;
  const x = line.right - bounds.left + gap;
  const y = line.top - bounds.top;
  let top = y + (line.height - trigger.offsetHeight) / 2;
  if (x > maxX) {
    top = y + line.height + gap;
    if (top > maxY) top = y - trigger.offsetHeight - gap;
  }
  trigger.style.left = `${Math.max(0, Math.min(x, maxX))}px`;
  trigger.style.top = `${Math.max(0, Math.min(top, maxY))}px`;
  trigger.style.visibility = "visible";
}
