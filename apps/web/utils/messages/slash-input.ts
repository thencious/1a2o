import { slashContextSchema, type SlashContext } from "./slash-context";
export function slashInput(target: EventTarget | null) {
  if (!target || (target as Node).nodeType !== 1) return null;
  const element = target as Element;
  if (element.closest(".xterm,[data-slash-ignore]")) return null;
  const node = element.closest("textarea,input,[contenteditable]");
  if (node?.matches("[data-chat-composer],[data-slash-native]")) {
    const field = node as HTMLTextAreaElement;
    // Once a slash starts a Messages command the native composer owns the
    // entire draft, including slashes in its arguments.
    if (field.hasAttribute("data-slash-native") && leadingCommand(field.value))
      return null;
    // These composers provide their own menu for a command at the start of the draft.
    if (
      !field.value.slice(0, field.selectionStart).trim() &&
      !field.value.slice(field.selectionEnd).trim()
    )
      return null;
  }
  if (
    !node ||
    node.matches('[contenteditable="false"],:disabled,[readonly]') ||
    node.closest('[inert],[aria-disabled="true"]')
  )
    return null;
  if (
    node.tagName === "INPUT" &&
    ![
      "text",
      "search",
      "email",
      "url",
      "tel",
      "number",
      "date",
      "time",
      "datetime-local",
      "month",
      "week",
    ].includes((node as HTMLInputElement).type)
  )
    return null;
  return node as HTMLInputElement | HTMLTextAreaElement | HTMLElement;
}
function allowsSlashAfter(char: string) {
  return char === "" || char === " ";
}

export function leadingCommand(text: string) {
  const command = text.trimStart();
  const index = text.length - command.length;
  return command.startsWith("/") && allowsSlashAfter(text.charAt(index - 1))
    ? command
    : "";
}

export function slashAtBoundary(node: HTMLElement) {
  if (node.tagName === "INPUT" || node.tagName === "TEXTAREA") {
    const input = node as HTMLInputElement;
    return allowsSlashAfter(
      input.value.charAt((input.selectionStart ?? input.value.length) - 1),
    );
  }
  const selection = node.ownerDocument.getSelection();
  if (!selection?.rangeCount || !node.contains(selection.anchorNode))
    return false;
  const range = selection.getRangeAt(0);
  const anchor = range.startContainer;
  const element =
    anchor.nodeType === 1 ? (anchor as Element) : anchor.parentElement;
  const block = element?.closest("p,li,div.cm-line,h1,h2,h3,h4,h5,h6");
  const before = selection.getRangeAt(0).cloneRange();
  before.selectNodeContents(block && node.contains(block) ? block : node);
  before.setEnd(anchor, range.startOffset);
  // Chromium uses a nonbreaking space to represent a typed trailing space in rich text.
  return allowsSlashAfter(before.toString().slice(-1).replace("\u00a0", " "));
}

export function pastedCommandStart(input: HTMLTextAreaElement, pasted: string) {
  const before = input.value.slice(0, input.selectionStart);
  return !before.trim() && pasted.trimStart().startsWith("/");
}

export function slashOrigin(
  node: HTMLElement,
  fallbackPath: string,
  inherited: Record<string, string> = {},
): SlashContext {
  const doc = node.ownerDocument;
  const panel =
    node.closest("[data-workspace-page]") ??
    doc.querySelector('[data-workspace-active="true"]') ??
    doc.body;
  const contextual =
    node.closest("[data-command-context]") ??
    panel.querySelector("[data-command-context]");
  const selection: Record<string, string> = { ...inherited };
  const pathname =
    node
      .closest("[data-workspace-page]")
      ?.getAttribute("data-workspace-page") || fallbackPath;
  const accountId = pathname.split("/")[1];
  if (accountId && !["settings", "shared", "organization"].includes(accountId))
    selection.emailAccountId = accountId;
  try {
    const data = JSON.parse(
      contextual?.getAttribute("data-command-context") ?? "{}",
    );
    for (const [key, value] of Object.entries(data))
      if (typeof value === "string")
        selection[key.slice(0, 100)] = value.slice(0, 2000);
  } catch {
    /* Navigation context remains useful without an item selection. */
  }
  const task = doc.querySelector<HTMLElement>(
    ".task-row.selected[data-task-id]",
  );
  const note = doc.querySelector<HTMLElement>(
    ".note-row.selected[data-note-id]",
  );
  if (task?.dataset.taskId) selection.taskId = task.dataset.taskId;
  if (note?.dataset.noteId) selection.noteId = note.dataset.noteId;
  if (note)
    selection.title = (note.querySelector("strong")?.textContent ?? "").slice(
      0,
      2000,
    );
  return slashContextSchema.parse({
    tab: inherited.tab ?? pathname.split("/")[2] ?? "settings",
    pathname,
    field: (
      node.getAttribute("aria-label") ||
      node
        .getAttribute("aria-labelledby")
        ?.split(/\s+/)
        .map((id) => doc.getElementById(id)?.textContent?.trim())
        .filter(Boolean)
        .join(" ") ||
      (node as HTMLInputElement).labels?.[0]?.textContent?.trim() ||
      node.getAttribute("placeholder") ||
      node.getAttribute("data-placeholder") ||
      node.getAttribute("name") ||
      node.id ||
      node.tagName.toLowerCase()
    ).slice(0, 200),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    capturedAt: new Date().toISOString(),
    selection: { ...selection, ...inherited },
  });
}

export type SlashSubmit = (text: string, context: SlashContext) => boolean;
