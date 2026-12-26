import { useLayoutEffect, useRef, type RefObject } from "react";
import promptStyles from "./agent-prompt.module.css";
import type { Turn } from "./conversation-history";
import {
  type ChatPlace,
  chatPlace,
  recall,
  remember as savePlace,
} from "./reading-position";

type ReadingPosition = {
  edge: () => number | undefined;
  gap: number;
  point?: ChatPlace["point"];
  bookmark?: ChatPlace;
  turnNode?: Element;
};

// An absent position follows live output. Only scrolling changes the saved
// character. In particular, fitting the whole turn during expansion must not
// discard the reader's place when the grid comes back.
export function useTranscriptScroll(
  transcript: RefObject<HTMLDivElement | null>,
  active: boolean,
  panel: string,
  turns: Turn[],
  cursor?: string,
) {
  const body = useRef<HTMLDivElement>(null);
  const position = useRef<ReadingPosition | null>(null);
  const key = `chat:${panel}`;
  const pending = useRef<ChatPlace | null | undefined>(undefined);
  const retry = useRef<(() => void) | null>(null);
  const hasOlder = useRef(!!cursor);
  useLayoutEffect(() => {
    hasOlder.current = !!cursor;
    const node = position.current?.turnNode;
    if (turns.length && (pending.current || (node && !node.isConnected)))
      retry.current?.();
  }, [turns, cursor]);

  useLayoutEffect(() => {
    const box = transcript.current;
    const content = body.current;
    if (!active || !box || !content) return;
    if (pending.current === undefined)
      pending.current = recall(key, chatPlace) ?? null;

    let applied = box.scrollTop;
    let width = box.clientWidth;
    let maxScroll = box.scrollHeight - box.clientHeight;
    const bottom = () => box.getBoundingClientRect().top + box.clientHeight;
    const prompts = content.getElementsByClassName(promptStyles.original);
    let pinned: HTMLButtonElement | null = null;
    // The bar sits over the scrollbar, outside the browser's scroll hit area.
    // Forward wheel input only on the bar. Leave native scrolling everywhere else.
    const scrollFromPrompt = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? box.clientHeight
          : event.deltaMode === WheelEvent.DOM_DELTA_LINE
            ? Number.parseFloat(getComputedStyle(box).lineHeight)
            : 1;
      event.preventDefault();
      box.scrollTop += event.deltaY * unit;
    };
    const unpin = () => {
      pinned?.removeEventListener("wheel", scrollFromPrompt);
      pinned?.removeAttribute("data-pinned");
      pinned = null;
    };
    const pinPrompt = () => {
      const next = promptAtTop(prompts, box.getBoundingClientRect().top);
      if (next === pinned) return;
      unpin();
      next?.setAttribute("data-pinned", "");
      next?.addEventListener("wheel", scrollFromPrompt, { passive: false });
      pinned = next;
    };

    const read = () =>
      maxScroll - box.scrollTop <= 1
        ? null
        : readPosition(content, bottom(), box.clientHeight);
    let disclosure: ReadingPosition | undefined;

    function record() {
      pending.current = null;
      position.current = read();
      savePlace(key, position.current?.bookmark);
    }

    const remember = () => {
      if (!box.clientHeight || box.scrollTop === applied) return;
      // The browser can clamp scrollTop before ResizeObserver runs during
      // a drag. That scroll belongs to the layout, not the reader.
      if (
        box.clientWidth !== width ||
        box.scrollHeight - box.clientHeight !== maxScroll
      )
        return;
      applied = box.scrollTop;
      disclosure = undefined;
      record();
      pinPrompt();
    };

    const restore = () => {
      if (!box.clientHeight) return;
      width = box.clientWidth;
      maxScroll = box.scrollHeight - box.clientHeight;
      // If more than a page arrived while disconnected, the new snapshot
      // has no overlap with the mounted turns. Reopen history as on reload.
      const previous = position.current;
      if (previous?.turnNode && !previous.turnNode.isConnected) {
        pending.current = previous.bookmark;
        position.current = null;
      }
      if (pending.current) {
        const state = restoreBookmark(
          box,
          content,
          pending.current,
          hasOlder.current,
        );
        applied = box.scrollTop;
        pinPrompt();
        if (state === "waiting") return;
        pending.current = null;
        if (state !== "gone") {
          position.current = state;
          return;
        }
        savePlace(key, null);
      }
      const saved = disclosure ?? position.current;
      if (!saved) {
        box.scrollTop = maxScroll;
      } else {
        const edge = saved.edge();
        if (edge !== undefined) {
          const delta = edge + saved.gap - bottom();
          if (Math.abs(delta) >= 0.5) box.scrollTop += delta;
        }
        if (edge === undefined || disclosure) record();
      }
      disclosure = undefined;
      applied = box.scrollTop;
      pinPrompt();
    };

    // When the reader opens a log, keep its disclosure in view instead of
    // jumping past the newly revealed output to the previous bottom line.
    function onDisclosure(event: MouseEvent) {
      const summary =
        event.target instanceof Element && event.target.closest("summary");
      if (!summary) return;
      const gap = bottom() - summary.getBoundingClientRect().bottom;
      disclosure = {
        edge: () =>
          summary.isConnected
            ? summary.getBoundingClientRect().bottom
            : undefined,
        gap,
      };
    }

    retry.current = restore;
    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(box);
    observer.observe(content);
    box.addEventListener("scroll", remember, { passive: true });
    box.addEventListener("click", onDisclosure, true);
    return () => {
      retry.current = null;
      observer.disconnect();
      unpin();
      box.removeEventListener("scroll", remember);
      box.removeEventListener("click", onDisclosure, true);
    };
  }, [active, transcript, key]);
  return body;
}

// A cold start initially has only the most recent summaries. Move to the
// top while paging back, then expose the target turn to its lazy loader.
// The normal scroll listener cancels this recovery if the reader moves.
function restoreBookmark(
  box: HTMLElement,
  content: HTMLElement,
  place: ChatPlace,
  hasOlder: boolean,
): ReadingPosition | "waiting" | "gone" {
  if (!content.childElementCount) return "waiting";
  const turn = content.querySelector<HTMLElement>(
    `[data-agent-turn="${CSS.escape(place.turn)}"]`,
  );
  if (!turn) {
    if (!hasOlder || content.childElementCount > place.depth + 24)
      return "gone";
    box.scrollTop = 0;
    return "waiting";
  }
  const top = box.getBoundingClientRect().top;
  const delta = turn.getBoundingClientRect().top - top;
  if (turn.hasAttribute("data-agent-summary")) {
    box.scrollTop += delta;
    return "waiting";
  }
  if (place.point) {
    const message = turn.querySelector(
      `[data-agent-message="${CSS.escape(place.point.message)}"]`,
    );
    if (message) {
      const hit = characterAt(message, place.point.offset);
      if (hit) {
        const range = document.createRange();
        const edge = characterBottom(range, hit.node, hit.index);
        // Reuse the exact character. Reading the new last visible character
        // here would drift by a line when an expanded panel returns to grid.
        const target = atCharacter(
          hit.node,
          hit.index,
          range,
          edge + place.gap,
        );
        box.scrollTop += edge + place.gap - top - box.clientHeight;
        return { ...target, bookmark: place, turnNode: turn };
      }
    }
  }
  box.scrollTop += delta - place.top;
  return readPosition(content, top + box.clientHeight, box.clientHeight);
}

// One turn can contain several prompts. Find the last fully scrolled past
// prompt, and retire it as soon as the next exchange reaches the top.
function promptAtTop(prompts: HTMLCollection, top: number) {
  let low = 0;
  let high = prompts.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (prompts[mid].getBoundingClientRect().bottom <= top) low = mid + 1;
    else high = mid;
  }
  if (!low) return null;
  const original = prompts[low - 1];
  const section = original.parentElement;
  if (!section || section.getBoundingClientRect().bottom <= top) return null;
  const button = original.nextElementSibling;
  return button instanceof HTMLButtonElement ? button : null;
}

function readPosition(
  content: HTMLElement,
  bottom: number,
  height: number,
): ReadingPosition {
  const range = document.createRange();
  const top = bottom - height;

  function visit(node: Node): ReadingPosition | undefined {
    if (node instanceof Text) {
      if (!node.length) return;
      range.selectNodeContents(node);
      const bounds = range.getBoundingClientRect();
      if (!bounds.height || bounds.top >= bottom || bounds.bottom < top) return;
      const end = lastCharacter(node, range, bottom, bounds.bottom <= bottom);
      if (!end) return;
      return atCharacter(node, end, range, bottom);
    }
    if (!(node instanceof Element) || node.hasAttribute("data-agent-prompt"))
      return;
    const rect = node.getBoundingClientRect();
    if (rect.top >= bottom || rect.bottom < top || !rect.height) return;
    if (node.matches("img, video, canvas, svg, iframe")) {
      const ratio = Math.min(1, (bottom - rect.top) / rect.height);
      return {
        edge: () => {
          const current = node.getBoundingClientRect();
          if (current.height) return current.top + ratio * current.height;
        },
        gap: Math.max(0, bottom - rect.bottom),
      };
    }
    for (let child = node.lastChild; child; child = child.previousSibling) {
      const found = visit(child);
      if (found) return found;
    }
  }

  // Skip entire offscreen turns. No hit testing, so panels below the fold
  // and panels temporarily covered by a menu work the same way.
  let low = 0;
  let high = content.children.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (content.children[mid].getBoundingClientRect().top < bottom)
      low = mid + 1;
    else high = mid;
  }
  for (let i = low - 1; i >= 0; i--) {
    const child = content.children[i];
    if (child.getBoundingClientRect().bottom < top) break;
    const found = visit(child);
    if (found) {
      const turn = child.getAttribute("data-agent-turn");
      if (turn) {
        found.turnNode = child;
        found.bookmark = {
          turn,
          depth: content.children.length - i,
          top: child.getBoundingClientRect().top - top,
          gap: found.gap,
          point: found.point,
        };
      }
      return found;
    }
  }
  const edge = () => content.getBoundingClientRect().top;
  return { edge, gap: bottom - edge() };
}

// Streamed Markdown can replace a text node (for example when a bold span
// closes). Keep a character offset inside the message for that case.
function atCharacter(
  node: Text,
  end: number,
  range: Range,
  bottom: number,
): ReadingPosition {
  const gap = bottom - characterBottom(range, node, end);
  let message = node.parentElement?.closest<HTMLElement>(
    "[data-agent-message]",
  );
  const id = message?.dataset.agentMessage;
  const turn = message?.closest("[data-agent-turn]");
  let offset = end;
  if (message) {
    const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
    for (
      let current = walker.nextNode();
      current && current !== node;
      current = walker.nextNode()
    ) {
      offset += (current as Text).length;
    }
  }
  let target = node;
  let index = end;
  return {
    gap,
    point: id ? { message: id, offset } : undefined,
    edge() {
      if (!target.isConnected || target.length < index) {
        if (!message?.isConnected && id && turn?.isConnected)
          message = turn.querySelector<HTMLElement>(
            `[data-agent-message="${CSS.escape(id)}"]`,
          );
        if (!message?.isConnected) return;
        const hit = characterAt(message, offset);
        if (!hit) return;
        target = hit.node;
        index = hit.index;
      }
      if (target.isConnected && index <= target.length)
        return characterBottom(range, target, index);
    },
  };
}

function characterAt(message: Element, offset: number) {
  const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
  let index = offset;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (index <= node.length) return { node, index };
    index -= node.length;
  }
}

// A line can wrap anywhere, including inside a single Markdown text node.
function lastCharacter(
  node: Text,
  range: Range,
  bottom: number,
  fits: boolean,
) {
  let low = fits ? node.length : 0;
  let high = node.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (characterBottom(range, node, mid) <= bottom) low = mid;
    else high = mid - 1;
  }
  while (low && /\s/u.test(node.data[low - 1])) low--;
  return low;
}

function characterBottom(range: Range, node: Text, end: number) {
  range.setStart(node, end - 1);
  range.setEnd(node, end);
  return range.getBoundingClientRect().bottom;
}
