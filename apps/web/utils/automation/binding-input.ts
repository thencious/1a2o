import type { ContactProperties } from "./contact-fields";
import { editorBookmark } from "./field-output";
import type { Domain, Workflow } from "./workspace";
import {
  hotkeyFromEvent,
  matchHotkeyRule,
  matchTextRule,
  quickRuleKey,
  ruleDomainAt,
} from "./activation";

export type RuleSelection = ContactProperties & {
  title?: string;
  text?: string;
  start?: string;
  end?: string;
  email?: string;
  sender?: string;
  account?: string;
  network?: string;
  itemId?: string;
  mailboxId?: string;
  calendarKey?: string;
  calendarId?: string;
  connectionId?: string;
  etag?: string;
  eventId?: string;
  messageId?: string;
  chatId?: string;
  conversationId?: string;
};

export function selectedRuleItem(
  target: Element,
  domain: Domain,
): RuleSelection {
  const active =
    document.querySelector('[data-workspace-active="true"]') ?? document;
  if (domain === "tasks" || domain === "notes") {
    const doc =
      target.ownerDocument === document
        ? active.querySelector<HTMLIFrameElement>(
            'iframe[src*="/api/user/todo/app"]',
          )?.contentDocument
        : target.ownerDocument;
    const row = doc?.querySelector<HTMLElement>(
      domain === "tasks"
        ? ".task-row.selected[data-task-id]"
        : ".note-row.selected[data-note-id]",
    );
    return { itemId: row?.dataset.taskId ?? row?.dataset.noteId };
  }
  const selector = `[data-rule-source="${domain}"]`;
  const reader =
    domain === "mail" ? target.closest('[data-testid="thread-reader"]') : null;
  const element =
    target.closest(selector) ??
    (domain === "agents" ? null : (reader ?? active).querySelector(selector));
  try {
    const item: RuleSelection = JSON.parse(
      element?.getAttribute("data-rule-item") ?? "{}",
    );
    const messageId =
      reader &&
      target.closest<HTMLElement>("[data-thread-message-id]")?.dataset
        .threadMessageId;
    if (messageId && messageId !== item.itemId)
      return { mailboxId: item.mailboxId, itemId: messageId, messageId };
    return item;
  } catch {
    return {};
  }
}

function typedLine(element: Element) {
  const doc = element.ownerDocument;
  if (element.matches("textarea,input")) {
    const field = element as HTMLInputElement;
    if (
      (element.tagName === "INPUT" &&
        !["text", "search"].includes(field.type)) ||
      field.readOnly ||
      field.disabled ||
      field.selectionStart !== field.value.length ||
      field.selectionEnd !== field.selectionStart
    )
      return;
    const text = field.value;
    return {
      text,
      remove: () => {
        if (field.value !== text) return;
        field.select();
        if (!doc.execCommand("delete")) {
          field.setRangeText("", 0, text.length, "end");
          field.dispatchEvent(new Event("input", { bubbles: true }));
        }
      },
    };
  }
  if (!element.closest('[contenteditable="true"],[contenteditable=""]')) return;
  const selection = doc.getSelection();
  if (!selection?.isCollapsed || !selection.rangeCount || !selection.anchorNode)
    return;
  const node = selection.anchorNode;
  const line = (
    node.nodeType === 1 ? (node as Element) : node.parentElement
  )?.closest("p,li,div.cm-line,h1,h2,h3,h4,h5,h6,[contenteditable=true]");
  if (!line || !element.contains(line) || line.closest("pre,code")) return;
  const range = selection.getRangeAt(0).cloneRange();
  const after = range.cloneRange();
  after.setEnd(line, line.childNodes.length);
  if (after.toString().trim()) return;
  range.setStart(line, 0);
  const text = range.toString();
  return {
    text,
    remove: () => {
      if (editorBookmark(element)?.removeLine?.(text)) return;
      if (!line.isConnected || range.toString() !== text) return;
      selection.removeAllRanges();
      selection.addRange(range);
      doc.execCommand("delete");
    },
  };
}

type ListenerOptions = {
  domain: Domain;
  rules: () => Workflow[];
  launch: (target: Element) => void;
  run: (
    rule: Workflow,
    text: string,
    argument: string,
    target: Element,
    remove?: () => void,
  ) => boolean;
};
export function listenForBindings(
  doc: Document,
  { domain, rules, launch, run }: ListenerOptions,
) {
  const literal = new WeakSet<Element>();
  const pasted = (event: Event) => {
    const field = event.target as Element;
    if (
      !field?.closest ||
      field.closest("[data-slash-native], [data-slash-ignore]")
    )
      return;
    if (!typedLine(field)?.text.trim()) literal.add(field);
  };
  const changed = (event: Event) => {
    const target = event.target as Element;
    if (literal.has(target) && !typedLine(target)?.text.trim())
      literal.delete(target);
  };
  const key = (e: KeyboardEvent) => {
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.keyCode === 229 ||
      e.getModifierState?.("AltGraph")
    )
      return;
    const field = e.target as Element;
    if (
      !field?.closest ||
      field.closest(
        '[data-workspace-active="false"],[data-slash-ignore], [data-chat-composer], [inert], input[type=password]',
      )
    )
      return;
    const page =
      field.closest("[data-workspace-page]") ??
      doc.defaultView?.frameElement?.closest("[data-workspace-page]");
    if (
      page &&
      (page.getAttribute("data-workspace-active") === "false" ||
        ruleDomainAt(page.getAttribute("data-workspace-page") ?? "") !== domain)
    )
      return;
    const hotkey = hotkeyFromEvent(e);
    const consume = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (hotkey === quickRuleKey) {
      consume();
      if (!e.repeat) launch(field);
      return;
    }
    if (hotkey) {
      const rule = matchHotkeyRule(hotkey, rules());
      if (rule) {
        consume();
        if (!e.repeat) run(rule, rule.command!, "", field);
      }
      return;
    }
    if (
      e.key !== "Enter" ||
      e.shiftKey ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.repeat ||
      literal.has(field) ||
      field.closest(
        '.xterm, [data-slash-native], [role="combobox"], [aria-autocomplete="list"]:not(.cm-content), .cm-content[aria-activedescendant], .cm-content[aria-expanded="true"]',
      )
    )
      return;
    // Agent CLI commands and terminal escape sequences must remain literal.
    if (
      domain === "agents" &&
      field.closest('[data-rule-source="agents"]') &&
      !field.matches("textarea")
    )
      return;
    const line = typedLine(field);
    if (!line?.text.trim() || line.text.includes("\n")) return;
    const match = matchTextRule(line.text, rules());
    if (!match?.rule.enabled) return;
    consume();
    run(match.rule, line.text, match.argument, field, line.remove);
  };
  doc.addEventListener("keydown", key, true);
  doc.addEventListener("paste", pasted, true);
  doc.addEventListener("drop", pasted, true);
  doc.addEventListener("input", changed, true);
  return () => {
    doc.removeEventListener("keydown", key, true);
    doc.removeEventListener("paste", pasted, true);
    doc.removeEventListener("drop", pasted, true);
    doc.removeEventListener("input", changed, true);
  };
}
