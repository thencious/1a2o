// A bookmark belongs to one editor and one revision of its contents. If it is
// stale the result stays in the rule inbox, where the user can still copy it.
export const captureEditorEvent = "1a2o:capture-rule-input";
export type EditorBookmark = {
  input: string;
  selection: string;
  insert: (text: string) => boolean;
  removeLine?: (text: string) => boolean;
};

export function editorBookmark(field: Element) {
  const detail: { bookmark?: EditorBookmark } = {};
  field.dispatchEvent(new CustomEvent(captureEditorEvent, { detail }));
  return detail.bookmark;
}

export function selectionRange(target: Element) {
  const selection = target.ownerDocument.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  return target.contains(range.commonAncestorContainer)
    ? range.cloneRange()
    : null;
}

export function captureRuleInput(target: Element, caret?: Range | null) {
  const doc = target.ownerDocument;
  const frame = doc.defaultView?.frameElement;
  const field = target.closest<HTMLElement>(
    'textarea, input, [contenteditable="true"], [contenteditable=""]',
  );
  if (
    !field ||
    field.closest(
      '.xterm, [data-slash-ignore], [aria-readonly="true"], [contenteditable="false"]',
    )
  )
    return;
  const bookmark = editorBookmark(field) ?? nativeBookmark(field, caret);
  if (!bookmark) return;
  let changed = false;
  const change = () => {
    changed = true;
  };
  field.addEventListener("input", change);
  const release = () => field.removeEventListener("input", change);
  return {
    input: bookmark.input.slice(0, 16_000),
    selection: bookmark.selection.slice(0, 16_000),
    release,
    insert(text: string) {
      release();
      const hidden =
        '[inert],[data-workspace-active="false"],[aria-hidden="true"]';
      if (
        changed ||
        !field.isConnected ||
        field.closest(hidden) ||
        !field.getClientRects().length ||
        (frame && (!frame.isConnected || frame.closest(hidden)))
      )
        return false;
      changed = true;
      return bookmark.insert(text);
    },
  };
}

function nativeBookmark(
  field: HTMLElement,
  caret?: Range | null,
): EditorBookmark | undefined {
  const doc = field.ownerDocument;
  if (field.matches("textarea,input")) {
    const control = field as HTMLInputElement | HTMLTextAreaElement;
    if (
      (field.tagName === "INPUT" &&
        !["text", "search"].includes(control.type)) ||
      control.readOnly ||
      control.disabled
    )
      return;
    const { value: input, selectionStart: from, selectionEnd: to } = control;
    if (from == null || to == null) return;
    return {
      input,
      selection: input.slice(from, to),
      insert(text) {
        if (
          control.value !== input ||
          control.readOnly ||
          control.disabled ||
          (field.tagName === "INPUT" && /[\n\r]/.test(text)) ||
          (control.maxLength >= 0 &&
            input.length - (to - from) + text.length > control.maxLength)
        )
          return false;
        const expected = input.slice(0, from) + text + input.slice(to);
        if (doc.activeElement === control) {
          control.setSelectionRange(from, to);
          if (doc.execCommand("insertText", false, text))
            return control.value === expected;
        }
        if (control.value !== input) return false;
        control.setRangeText(text, from, to, "end");
        control.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            inputType: "insertText",
            data: text,
          }),
        );
        return control.value === expected;
      },
    };
  }
  const range = caret ?? selectionRange(field);
  if (!range || !field.contains(range.commonAncestorContainer)) return;
  const input = field.innerText;
  const selection = range.toString();
  return {
    input,
    selection,
    insert(text) {
      if (
        !field.isContentEditable ||
        !field.contains(range.commonAncestorContainer) ||
        field.innerText !== input ||
        range.toString() !== selection
      )
        return false;
      const active = doc.activeElement;
      if (
        active &&
        active !== doc.body &&
        active !== field &&
        !field.contains(active)
      )
        return false;
      const current = doc.getSelection();
      if (!current) return false;
      field.focus({ preventScroll: true });
      current.removeAllRanges();
      current.addRange(range);
      return doc.execCommand("insertText", false, text);
    },
  };
}
