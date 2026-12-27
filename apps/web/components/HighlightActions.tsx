"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { Workflow } from "@/utils/automation/workspace";

export type Highlight = {
  target: HTMLElement;
  text: string;
  rect: DOMRect;
  items?: boolean;
  caret?: Range;
};

const toolbar = "[data-highlight-actions]";
const excluded =
  '[inert],[aria-hidden="true"],[data-workspace-active="false"],[data-slash-ignore],.xterm,nav,[data-sidebar],input[type=password],[autocomplete="one-time-code"]';

function readSelection(doc: Document): Highlight | null {
  const active = doc.activeElement;
  if (active?.matches("textarea,input")) {
    const field = active as HTMLTextAreaElement | HTMLInputElement;
    if (field.closest(excluded)) return null;
    // A chat can keep the composer focused while text is selected in
    // its transcript. Only prefer the field if it owns a real range.
    if (
      field.selectionStart != null &&
      field.selectionEnd != null &&
      field.selectionEnd > field.selectionStart
    ) {
      const text = field.value.slice(field.selectionStart, field.selectionEnd);
      if (text.trim())
        return { target: field, text, rect: field.getBoundingClientRect() };
    }
  }
  const selection = doc.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const caret = selection.getRangeAt(0).cloneRange();
  const node = caret.commonAncestorContainer;
  const target =
    node.nodeType === 1 ? (node as HTMLElement) : node.parentElement;
  if (
    !target ||
    target.closest(excluded) ||
    ((target === doc.body || target === doc.documentElement) &&
      !doc.defaultView?.frameElement)
  )
    return null;
  const text = selection.toString();
  const rect = caret.getBoundingClientRect();
  return text.trim() && (rect.width || rect.height)
    ? { target, text, rect, caret }
    : null;
}

// Only read a selection after a deliberate gesture. No observers on every
// text update, and no network request until the user chooses a button.
export function listenForHighlights(
  doc: Document,
  show: (value: Highlight | null) => void,
) {
  const win = doc.defaultView!;
  let frame = 0;
  let dragging = false;
  const hide = () => {
    win.cancelAnimationFrame(frame);
    show(null);
  };
  const gesture = (e: Event) => {
    const target = (e.target as Element)?.closest?.<HTMLElement>(
      "[data-highlight-items]",
    );
    if ((e.target as Element)?.closest?.(toolbar)) return;
    if (e.type === "pointerdown") {
      dragging = true;
      hide();
      return;
    }
    if (e.type === "pointerup" || e.type === "pointercancel") dragging = false;
    if (dragging) return;
    win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(() => {
      if (win.frameElement?.closest(excluded)) return;
      const selected = readSelection(doc);
      if (selected) return show(selected);
      const items = target?.dataset.highlightItems;
      if (target && items?.trim() && !target.closest(excluded)) {
        const anchor =
          (e.target as Element).closest(
            'button,[role="row"],[role="listitem"]',
          ) ?? target;
        return show({
          target,
          text: items,
          items: true,
          rect: anchor.getBoundingClientRect(),
        });
      }
      hide();
    });
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") hide();
    else if (
      e.shiftKey ||
      ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") ||
      e.key === " "
    )
      gesture(e);
  };
  const scroll = (e: Event) => {
    if (!(e.target as Element)?.closest?.(toolbar)) hide();
  };
  const events = [
    "pointerdown",
    "pointerup",
    "pointercancel",
    "click",
    "select",
    "selectionchange",
  ];
  for (const name of events) doc.addEventListener(name, gesture, true);
  doc.addEventListener("keyup", key, true);
  doc.addEventListener("scroll", scroll, true);
  win.addEventListener("resize", hide);
  return () => {
    win.cancelAnimationFrame(frame);
    for (const name of events) doc.removeEventListener(name, gesture, true);
    doc.removeEventListener("keyup", key, true);
    doc.removeEventListener("scroll", scroll, true);
    win.removeEventListener("resize", hide);
  };
}

export function HighlightActions({
  selection,
  rules,
  run,
  close,
}: {
  selection: Highlight;
  rules: Workflow[];
  run: (rule: Workflow) => void;
  close: () => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const { target, rect, text } = selection;
  useLayoutEffect(() => {
    if (!bar.current) return;
    const frame =
      target.ownerDocument.defaultView?.frameElement?.getBoundingClientRect();
    const { width, height } = bar.current.getBoundingClientRect();
    const x = (frame?.left ?? 0) + rect.left + rect.width / 2;
    const above = (frame?.top ?? 0) + rect.top - height - 8;
    const below = (frame?.top ?? 0) + rect.bottom + 8;
    setPosition({
      left: Math.max(8, Math.min(x - width / 2, window.innerWidth - width - 8)),
      top: Math.max(
        8,
        Math.min(above >= 8 ? above : below, window.innerHeight - height - 8),
      ),
    });
  }, [rect, target]);
  const container =
    (target.ownerDocument.defaultView?.frameElement ?? target).closest(
      '[role="dialog"],dialog',
    ) ?? document.body;
  return createPortal(
    <div
      ref={bar}
      data-highlight-actions=""
      data-slash-ignore=""
      role="group"
      aria-label="Automations for selection"
      className="fixed z-[2147483646] flex max-h-[min(40dvh,16rem)] max-w-[calc(100vw-1rem)] flex-wrap items-center gap-0.5 overflow-y-auto rounded-xl border bg-popover p-1 text-sm text-popover-foreground shadow-lg"
      style={position}
      onMouseDown={(event) => event.preventDefault()}
    >
      {text.length > 16_000 ? (
        <span className="px-2 text-xs">Select up to 16,000 characters.</span>
      ) : (
        rules.map((rule) => (
          <button
            type="button"
            key={`${rule.trigger}-${rule.id}`}
            onClick={() => run(rule)}
            className="min-h-8 max-w-64 truncate rounded-lg px-2.5 text-sm font-medium hover:bg-muted focus-visible:bg-muted"
          >
            {rule.name}
          </button>
        ))
      )}
      <button
        type="button"
        aria-label="Hide selection actions"
        className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
        onClick={close}
      >
        <X className="size-4" />
      </button>
    </div>,
    container,
  );
}
