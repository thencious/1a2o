"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { RuleResults } from "./RuleResults";
import { useRuleLauncher } from "./RuleLauncher";
import { useStableCallback } from "@/hooks/useStableCallback";
import { useChatCommands } from "@/providers/ChatProvider";
import { useSidebar } from "@/components/ui/sidebar";
import {
  inlineMessageCommandEvent,
  slashChatEvent,
} from "@/utils/messages/slash-context";
import {
  slashAtBoundary,
  slashInput,
  slashOrigin,
} from "@/utils/messages/slash-input";

type Prompt = {
  source: HTMLElement;
  context: ReturnType<typeof slashOrigin>;
  text: string;
};

export function SlashCommandRuntime() {
  const pathname = usePathname();
  const { domain, attachBindings, submitText, launcher } =
    useRuleLauncher(pathname);
  const agents = pathname.split("/")[2] === "agents";
  const chat = useChatCommands();
  const sidebar = useSidebar();
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const submit = useStableCallback(
    (text: string, context: Prompt["context"]) => {
      if (!chat.canSubmit()) return false;
      const show = (names: string[]) =>
        names.includes("chat-sidebar") ? names : [...names, "chat-sidebar"];
      sidebar.setOpen(show);
      sidebar.setOpenMobile(show);
      chat.submitTextMessage(text, context).catch(() => {
        chat.setInput(text);
        chat.setSourceContext(context);
      });
      return true;
    },
  );

  useEffect(() => {
    const show = (
      source: HTMLElement,
      text: string,
      inherited: Record<string, string>,
    ) => {
      flushSync(() =>
        setPrompt({
          source,
          text,
          context: slashOrigin(source, pathname, inherited),
        }),
      );
    };
    const external = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (typeof detail?.text !== "string" || !detail.text.startsWith("/"))
        return;
      const source =
        event.target instanceof HTMLElement
          ? event.target
          : (document.querySelector<HTMLElement>(
              '[data-workspace-active="true"]',
            ) ?? document.body);
      if (agents) return;
      if (detail.submit)
        detail.accepted =
          submitText(detail.text, source) ??
          submit(detail.text, slashOrigin(source, pathname, detail.selection));
      else {
        show(source, detail.text, detail.selection ?? {});
        detail.accepted = true;
      }
    };
    window.addEventListener(slashChatEvent, external);
    const attach = (doc: Document, inherited: Record<string, string>) => {
      const release = attachBindings(doc);
      if (agents) return release ?? (() => {});
      const start = (event: Event) => {
        const source = slashInput(event.target);
        if (!source || !slashAtBoundary(source) || !event.cancelable) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        show(source, "/", inherited);
      };
      const key = (event: KeyboardEvent) => {
        if (
          event.key === "/" &&
          !event.isComposing &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.metaKey
        )
          start(event);
      };
      const beforeInput = (event: InputEvent) => {
        if (
          event.inputType === "insertText" &&
          event.data === "/" &&
          !event.isComposing
        )
          start(event);
      };
      doc.addEventListener("keydown", key, true);
      doc.addEventListener("beforeinput", beforeInput, true);
      return () => {
        release?.();
        doc.removeEventListener("keydown", key, true);
        doc.removeEventListener("beforeinput", beforeInput, true);
      };
    };
    const detach = attach(document, {});
    const frames = new Map<HTMLIFrameElement, () => void>();
    const selector = 'iframe[src*="/api/user/todo/app"]';
    const scan = () => {
      for (const [frame, dispose] of frames)
        if (!frame.isConnected) {
          dispose();
          frames.delete(frame);
        }
      for (const frame of document.querySelectorAll<HTMLIFrameElement>(
        selector,
      )) {
        if (frames.has(frame)) continue;
        let detachFrame: (() => void) | undefined;
        const load = () => {
          detachFrame?.();
          const doc = frame.contentDocument;
          if (doc)
            detachFrame = attach(doc, {
              tab: frame.src.includes("workspace=notes") ? "notes" : "todo",
              frame: frame.title,
            });
        };
        frame.addEventListener("load", load);
        frames.set(frame, () => {
          frame.removeEventListener("load", load);
          detachFrame?.();
        });
        load();
      }
    };
    const observer = new MutationObserver((records) => {
      if (
        records.some((record) =>
          [...record.addedNodes, ...record.removedNodes].some(
            (node) =>
              node instanceof Element &&
              (node.matches(selector) || node.querySelector(selector)),
          ),
        )
      )
        scan();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    scan();
    return () => {
      setPrompt(null);
      observer.disconnect();
      detach();
      window.removeEventListener(slashChatEvent, external);
      for (const dispose of frames.values()) dispose();
    };
  }, [pathname, submit, attachBindings, submitText, agents]);
  if (launcher) return launcher;
  return (
    <>
      {domain && <RuleResults key={domain} domain={domain} />}
      {prompt ? (
        <CommandPrompt
          prompt={prompt}
          close={() => setPrompt(null)}
          submit={(text, context, caret) =>
            submitText(text, prompt.source, caret) ?? submit(text, context)
          }
        />
      ) : null}
    </>
  );
}

function CommandPrompt({
  prompt,
  close,
  submit,
}: {
  prompt: Prompt;
  close: () => void;
  submit: (
    text: string,
    context: Prompt["context"],
    caret?: Range | null,
  ) => boolean;
}) {
  const { source, context } = prompt;
  const doc = source.ownerDocument;
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<Range | null>(null);

  function leaveCommand(replacement: string) {
    close();
    source.focus({ preventScroll: true });
    const selection = doc.getSelection();
    if (caret.current && selection) {
      selection.removeAllRanges();
      selection.addRange(caret.current);
    }
    // Use the source editor's native editing and undo path for any surviving text.
    if (replacement) doc.execCommand("insertText", false, replacement);
  }

  function edited(field: HTMLInputElement) {
    field.setCustomValidity("");
    field.size = Math.max(1, field.value.length);
    if (field.value.trimStart().startsWith("/")) return;
    leaveCommand(field.value);
  }

  useLayoutEffect(() => {
    const field = input.current!;
    const panel = box.current!;
    const win = doc.defaultView!;
    const selection = doc.getSelection();
    caret.current =
      source.isContentEditable && selection?.rangeCount
        ? selection.getRangeAt(0).cloneRange()
        : null;
    const caretNode = caret.current?.startContainer;
    const textElement =
      caretNode?.nodeType === 1
        ? (caretNode as Element)
        : caretNode?.parentElement;
    const style = win.getComputedStyle(textElement ?? source);
    const lineHeight =
      Number.parseFloat(style.lineHeight) ||
      Number.parseFloat(style.fontSize) * 1.2;
    const isTextArea = source.tagName === "TEXTAREA";
    const control =
      source.tagName === "INPUT" || isTextArea
        ? (source as HTMLInputElement)
        : null;
    const offset = control?.selectionStart ?? control?.value.length ?? 0;
    const mirror = control && offset > 0 ? doc.createElement("div") : null;
    const marker = doc.createElement("span");
    if (control && mirror) {
      Object.assign(mirror.style, {
        position: "fixed",
        visibility: "hidden",
        pointerEvents: "none",
        top: "0",
        left: "0",
        font: style.font,
        lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing,
        whiteSpace: isTextArea ? style.whiteSpace : "pre",
        overflowWrap: style.overflowWrap,
        direction: style.direction,
        tabSize: style.tabSize,
        textAlign: style.textAlign,
        padding: "0",
        border: "0",
        margin: "0",
      });
      marker.textContent = control.value.slice(offset) || "\u200b";
      mirror.append(control.value.slice(0, offset), marker);
      doc.body.append(mirror);
    }
    let surface: Element | null = textElement ?? source;
    while (surface) {
      const color = win.getComputedStyle(surface).backgroundColor;
      if (color !== "transparent" && color !== "rgba(0, 0, 0, 0)") {
        panel.style.setProperty("--command-surface", color);
        break;
      }
      surface = surface.parentElement;
    }
    field.style.setProperty("field-sizing", "content");
    field.style.fontSize = `${Number.parseFloat(style.fontSize) * 0.9}px`;
    panel.style.color = style.color;
    panel.style.direction = style.direction;
    const position = () => {
      const rect = source.getBoundingClientRect();
      const caretRect = caret.current?.getClientRects()[0];
      // An empty editor paragraph has a line box even when its caret range has none.
      const cursor = caretRect?.height
        ? caretRect
        : textElement !== source
          ? textElement?.getBoundingClientRect()
          : undefined;
      const leftEdge =
        rect.left +
        source.clientLeft +
        Number.parseFloat(style.paddingLeft || "0");
      const rightEdge =
        rect.left +
        source.clientLeft +
        source.clientWidth -
        Number.parseFloat(style.paddingRight || "0");
      if (mirror) mirror.style.width = `${Math.max(1, rightEdge - leftEdge)}px`;
      const markerRect = mirror ? marker.getClientRects()[0] : null;
      const left = Math.max(
        leftEdge,
        Math.min(
          rightEdge - 16,
          cursor?.height
            ? cursor.left
            : leftEdge + (markerRect?.left ?? 0) - source.scrollLeft,
        ),
      );
      const height = Math.min(
        rect.height || lineHeight,
        Math.max(lineHeight, cursor?.height ?? 0),
      );
      const top = cursor?.height
        ? cursor.top + (cursor.height - height) / 2
        : isTextArea
          ? rect.top +
            source.clientTop +
            Number.parseFloat(style.paddingTop || "0") +
            (markerRect?.top ?? 0) -
            source.scrollTop
          : source.isContentEditable
            ? rect.top +
              source.clientTop +
              Number.parseFloat(style.paddingTop || "0")
            : rect.top + (rect.height - height) / 2;
      Object.assign(panel.style, {
        left: `${left}px`,
        top: `${top}px`,
        height: `${height}px`,
        width: `${Math.max(1, rightEdge - left)}px`,
      });
    };
    field.value = prompt.text;
    field.size = Math.max(1, field.value.length);
    panel.showPopover?.();
    position();
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
    const observer = new ResizeObserver(position);
    observer.observe(source);
    doc.addEventListener("scroll", position, true);
    win.addEventListener("resize", position);
    return () => {
      observer.disconnect();
      mirror?.remove();
      doc.removeEventListener("scroll", position, true);
      win.removeEventListener("resize", position);
    };
  }, [doc, prompt, source]);
  return createPortal(
    <div
      ref={box}
      popover="manual"
      data-slash-ignore=""
      style={{
        position: "fixed",
        inset: "auto",
        zIndex: 2_147_483_647,
        margin: 0,
        padding: 0,
        border: 0,
        overflow: "visible",
        background: "var(--command-surface, Canvas)",
      }}
    >
      <input
        ref={input}
        aria-label={`AI command from ${context.field}`}
        aria-keyshortcuts="Enter Escape"
        autoComplete="off"
        spellCheck={false}
        onBlur={close}
        style={{
          display: "block",
          height: "100%",
          width: "auto",
          maxWidth: "100%",
          fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
          lineHeight: 1,
          color: "inherit",
          boxSizing: "border-box",
          margin: 0,
          padding: "0 0.35em",
          border: 0,
          borderRadius: 4,
          minWidth: 0,
          minHeight: 0,
          outline: "none",
          boxShadow: "none",
          background:
            "color-mix(in srgb, currentColor 12%, var(--command-surface, Canvas))",
        }}
        onInput={(event) => {
          if (!(event.nativeEvent as InputEvent).isComposing)
            edited(event.currentTarget);
        }}
        onCompositionEnd={(event) => edited(event.currentTarget)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            leaveCommand("");
          } else if (event.key === "Enter") {
            event.preventDefault();
            const field = event.currentTarget;
            const text = field.value.trim();
            if (!text.startsWith("/") || !text.slice(1).trim()) return;
            if (source.hasAttribute("data-slash-native")) {
              source.dispatchEvent(
                new CustomEvent(inlineMessageCommandEvent, { detail: text }),
              );
              close();
            } else if (submit(text, context, caret.current)) close();
            else {
              field.setCustomValidity("Chat is busy. Press Enter to retry.");
              field.reportValidity();
            }
          }
        }}
      />
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          insetInlineStart: 0,
          top: "calc(100% + 1px)",
          font: "9px/1 system-ui, sans-serif",
          whiteSpace: "nowrap",
          color:
            "color-mix(in srgb, currentColor 65%, var(--command-surface, Canvas))",
          background: "var(--command-surface, Canvas)",
          pointerEvents: "none",
        }}
      >
        AI command
      </span>
    </div>,
    source.closest('[role="dialog"],dialog') ?? doc.body,
  );
}
