import type { IBuffer, IMarker, Terminal } from "@xterm/xterm";
import { cliPlace, type CliPlace, recall, remember } from "./reading-position";

type ScrollTerminal = {
  readonly buffer: { readonly active: IBuffer };
  readonly rows: number;
  registerMarker(offset: number): IMarker | undefined;
};

type TerminalAnchor = CliPlace & {
  marker?: IMarker;
  suffix: string;
};

// xterm may discard the physical row on reflow. Its logical first row
// survives, so track a character within that line, not a row from the end.
export function readTerminalAnchor(
  terminal: ScrollTerminal,
): TerminalAnchor | undefined {
  const buffer = terminal.buffer.active;
  if (buffer.type !== "normal" || buffer.viewportY === buffer.baseY) return;
  const bottom = buffer.viewportY + terminal.rows - 1;
  let row = bottom;
  while (row > buffer.viewportY && !lineText(buffer, row)) row--;
  return anchorAt(terminal, row, lineText(buffer, row).length, bottom - row);
}

function anchorAt(
  terminal: ScrollTerminal,
  row: number,
  end: number,
  gap: number,
) {
  const buffer = terminal.buffer.active;
  let start = row;
  let offset = end;
  let suffix = lineText(buffer, row).slice(0, end).slice(-48);
  while (start && buffer.getLine(start)?.isWrapped) {
    const previous = lineText(buffer, --start);
    offset += previous.length;
    if (suffix.length < 48) suffix = (previous + suffix).slice(-48);
  }
  // The same prefix may occur on many lines. Its logical line number
  // stays stable when a reconnect replays at a different terminal width.
  let line = 0;
  for (let i = 1; i <= start; i++) {
    if (!buffer.getLine(i)?.isWrapped) line++;
  }
  return {
    marker: terminal.registerMarker(start - buffer.baseY - buffer.cursorY),
    offset,
    suffix,
    line,
    gap,
  };
}

export function terminalAnchorTop(
  terminal: ScrollTerminal,
  anchor?: TerminalAnchor,
) {
  const buffer = terminal.buffer.active;
  if (!anchor || buffer.type !== "normal") return buffer.baseY;
  let row = markedRow(buffer, anchor);
  if (row === undefined) {
    // A reconnect can leave the old marker attached to a retired buffer.
    // Reattach by text across any new line breaks in the PTY redraw.
    const matched = findReplayedCharacter(buffer, anchor);
    if (!matched) return buffer.baseY;
    row = matched.row;
    anchor.marker?.dispose();
    Object.assign(anchor, anchorAt(terminal, row, matched.end, anchor.gap));
  }
  return Math.min(
    buffer.baseY,
    Math.max(0, row + anchor.gap - terminal.rows + 1),
  );
}

function markedRow(buffer: IBuffer, anchor: TerminalAnchor) {
  let row = anchor.marker?.line ?? -1;
  if (row < 0) return;
  let end = anchor.offset;
  let previous = "";
  while (row < buffer.length) {
    const text = lineText(buffer, row);
    if (end <= text.length) {
      if ((previous + text.slice(0, end)).endsWith(anchor.suffix)) return row;
      return;
    }
    if (!buffer.getLine(row + 1)?.isWrapped) return;
    end -= text.length;
    previous = (previous + text).slice(-anchor.suffix.length);
    row++;
  }
}

function lineText(buffer: IBuffer, row: number) {
  return (
    buffer.getLine(row)?.translateToString(true).replace(/\s+/gu, "") ?? ""
  );
}

export function terminalPlace(terminal: ScrollTerminal): CliPlace | undefined {
  const anchor = readTerminalAnchor(terminal);
  if (!anchor) return;
  const { marker, offset, gap, line } = anchor;
  marker?.dispose();
  return { line, offset, gap };
}

export function replayTerminalPlace(terminal: ScrollTerminal, place: CliPlace) {
  const buffer = terminal.buffer.active;
  if (buffer.type !== "normal" || place.line >= buffer.length) return;
  let { line, offset } = place;
  let row = 0;
  while (line > 0 && ++row < buffer.length) {
    if (!buffer.getLine(row)?.isWrapped) line--;
  }
  while (row < buffer.length) {
    const width = lineText(buffer, row).length;
    if (offset <= width || !buffer.getLine(row + 1)?.isWrapped)
      return anchorAt(terminal, row, Math.min(width, offset), place.gap);
    row++;
    offset -= width;
  }
}

function findReplayedCharacter(
  buffer: IBuffer,
  { suffix, line: prior }: TerminalAnchor,
) {
  if (!suffix) return;
  let prefix = "";
  let line = 0;
  let distance = Number.POSITIVE_INFINITY;
  let best: { row: number; end: number } | undefined;
  for (let row = 0; row < buffer.length; row++) {
    if (row && !buffer.getLine(row)?.isWrapped) line++;
    if (line - prior >= distance) break;
    const text = prefix + lineText(buffer, row);
    const index = text.indexOf(suffix);
    if (index >= 0 && Math.abs(prior - line) < distance) {
      distance = Math.abs(prior - line);
      best = { row, end: index + suffix.length - prefix.length };
    }
    prefix = text.slice(Math.max(0, text.length - suffix.length + 1));
  }
  return best;
}

// Apply the saved point after xterm has updated its scroll dimensions. Keep
// the original character over successive resizes until the reader scrolls.
export function trackTerminalViewport(terminal: Terminal, panel: () => string) {
  let anchor: TerminalAnchor | undefined;
  let frame = 0;
  let replaying = false;
  let settled = 0;
  let initialized = false;
  let hasPlace = false;

  function capture() {
    if (replaying || frame) return;
    settled = terminal.buffer.active.viewportY;
    anchor ??= readTerminalAnchor(terminal);
  }

  function release() {
    cancelAnimationFrame(frame);
    frame = 0;
    anchor?.marker?.dispose();
    anchor = undefined;
  }
  function restore() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const top = terminalAnchorTop(terminal, anchor);
      // xterm's scrollbar can still be at its pre-resize position while
      // the buffer has already reflowed. Move from that position first.
      const buffer = terminal.buffer.active;
      const distance = top - Math.min(settled, buffer.baseY);
      if (distance) terminal.scrollLines(distance);
      if (buffer.viewportY !== top) terminal.scrollToLine(top);
      settled = buffer.viewportY;
      frame = 0;
    });
  }
  const key = terminal.onKey(release);
  const scroll = terminal.onScroll((top) => {
    if (!initialized || frame || replaying) return;
    if (anchor && top === settled) return;
    if (anchor) release();
    const saved = terminalPlace(terminal);
    if (saved || hasPlace) remember(`cli:${panel()}`, saved);
    hasPlace = !!saved;
  });

  return {
    resize(cols: number, rows: number) {
      if (cols === terminal.cols && rows === terminal.rows) return;
      capture();
      terminal.resize(cols, rows);
      if (!replaying) restore();
    },
    beforeReplay() {
      capture();
      // xterm can keep a numeric marker alive after its buffer is replaced.
      // Force a match against the incoming lines, even for identical prefixes.
      anchor?.marker?.dispose();
      cancelAnimationFrame(frame);
      frame = 0;
      replaying = true;
    },
    afterReplay() {
      if (!initialized) {
        initialized = true;
        const saved = recall(`cli:${panel()}`, cliPlace);
        if (saved) {
          hasPlace = true;
          anchor = replayTerminalPlace(terminal, saved);
        }
      }
      replaying = false;
      restore();
    },
    release,
    dispose() {
      scroll.dispose();
      key.dispose();
      release();
    },
  };
}
