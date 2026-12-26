import type { IBuffer, IMarker, Terminal } from "@xterm/xterm";

// Only inspect scrollback. Codex paints sent prompts with a dim chevron.
// The editable footer uses the same glyph, but only its hint text is dim.
export function lastSentPrompt(buffer: IBuffer, end: number, start = 0) {
  const cell = buffer.getNullCell();
  for (let row = end; row >= start; row--) {
    const line = buffer.getLine(row);
    const first = line?.getCell(0, cell);
    if (
      first?.getChars() === "›" &&
      first.isDim() &&
      line?.getCell(1, cell)?.getChars() === " "
    )
      return row;
  }
  return -1;
}

export function promptPreview(buffer: IBuffer, row: number) {
  // Leave the actual prompt visible until its first line has scrolled away.
  if (row < 0 || row >= buffer.viewportY || buffer.type !== "normal") return "";
  const line = buffer.getLine(row);
  const first = line?.getCell(0);
  if (!first || !line) return "";
  let text = line.translateToString(true).trimEnd();
  for (let i = row + 1; i < Math.min(row + 3, buffer.viewportY); i++) {
    const next = buffer.getLine(i);
    const cell = next?.getCell(0);
    if (
      !next ||
      !cell ||
      first.getBgColorMode() !== cell.getBgColorMode() ||
      first.getBgColor() !== cell.getBgColor()
    )
      break;
    const value = next.translateToString(true).trimEnd();
    if (!value || (!next.isWrapped && !value.startsWith("  "))) break;
    text += next.isWrapped ? value : ` ${value.trimStart()}`;
  }
  return text;
}

// Markers follow xterm's circular scrollback, including when the oldest rows
// drop off. Normal output only requires inspecting newly scrolled lines.
export function pinTerminalPrompt(
  terminal: Terminal,
  overlay: HTMLElement,
  release: () => void,
) {
  let prompt: IMarker | undefined;
  let viewport: IMarker | undefined;

  function reset() {
    prompt?.dispose();
    viewport?.dispose();
    prompt = viewport = undefined;
    overlay.textContent = "";
  }
  function render() {
    const buffer = terminal.buffer.active;
    const top = buffer.viewportY;
    if (buffer.type !== "normal" || !top) {
      if (viewport) reset();
      return;
    }
    const previous = viewport?.line ?? -1;
    if (previous === top && !prompt?.isDisposed) return;
    const mark = (row: number) =>
      terminal.registerMarker(row - buffer.baseY - buffer.cursorY);
    const current = prompt?.line ?? -1;
    if (current > top || previous < 0 || previous < top || prompt?.isDisposed) {
      const start = previous < top && !prompt?.isDisposed ? previous + 1 : 0;
      const found = lastSentPrompt(buffer, top, start);
      if (found >= 0 || start === 0) {
        prompt?.dispose();
        prompt = found >= 0 ? mark(found) : undefined;
      }
    }
    viewport?.dispose();
    viewport = mark(top);
    const text = promptPreview(buffer, prompt?.line ?? -1);
    if (overlay.textContent !== text) overlay.textContent = text;
  }

  function jump(event: MouseEvent) {
    event.stopPropagation();
    if (
      !prompt ||
      prompt.isDisposed ||
      prompt.line < 0 ||
      terminal.buffer.active.type !== "normal"
    )
      return;
    release();
    terminal.scrollToLine(prompt.line);
  }
  overlay.addEventListener("click", jump);
  const events = [
    terminal.onRender(render),
    terminal.onResize(reset),
    terminal.buffer.onBufferChange(reset),
  ];
  return () => {
    overlay.removeEventListener("click", jump);
    for (const event of events) event.dispose();
    reset();
  };
}
