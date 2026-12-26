import type { IBufferLine, ILinkProvider, Terminal } from "@xterm/xterm";
import { localFile } from "./artifact-files";

// Codex renders Markdown links as "label (path)", hard-wrapped and indented.
// Give each physical line its own hit area so padding doesn't become a link.
export function terminalFileLinks(
  terminal: Terminal,
  reveal: (path: string) => void,
): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const buffer = terminal.buffer.active;
      const line = buffer.getLine(y - 1);
      if (!line) return callback(undefined);
      const current = line.translateToString(true).trimEnd();
      if (!current) return callback(undefined);
      let above = "";
      let below = "";
      for (let i = 1; i <= 12; i++) {
        const row = buffer
          .getLine(y - 1 - i)
          ?.translateToString(true)
          .trim();
        if (!row) break;
        above = `${row}\n${above}`;
      }
      for (let i = 1; i <= 12; i++) {
        const row = buffer
          .getLine(y - 1 + i)
          ?.translateToString(true)
          .trim();
        if (!row) break;
        below += `\n${row}`;
      }
      const trimmed = current.trimStart();
      const indent = current.length - trimmed.length;
      const text = above + trimmed + below;
      const offset = above.length - indent;
      const links = [];
      for (const match of text.matchAll(/\(((?:[^()]|\([^()]*\))+)\)/g)) {
        const path = match[1].replace(/^<|>$/g, "");
        if (!localFile(path.replaceAll("\n", ""))) continue;
        const start = Math.max(indent, match.index + 1 - offset);
        const end = Math.min(
          current.length,
          match.index + match[0].length - 1 - offset,
        );
        if (start >= end) continue;
        links.push({
          text: path,
          range: {
            start: { x: column(line, start) + 1, y },
            end: { x: column(line, end), y },
          },
          activate: () => reveal(path),
        });
      }
      callback(links);
    },
  };
}

// String offsets can differ from terminal cell positions after wide glyphs.
function column(line: IBufferLine, index: number) {
  let offset = index;
  let x = 0;
  while (x < line.length && offset > 0) {
    const cell = line.getCell(x);
    offset -= cell?.getChars().length || 1;
    x += cell?.getWidth() || 1;
  }
  return x;
}
