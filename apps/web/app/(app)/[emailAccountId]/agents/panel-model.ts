import type { Terminal } from "@xterm/xterm";
import type { ModelChoice } from "./agent-schedules";

// Only the CLI status line below the editor's full-width divider is a source
// of model settings. History, command output and the editable prompt aren't.
export function terminalModel(
  terminal: Pick<Terminal, "buffer" | "rows" | "cols">,
): ModelChoice | undefined {
  const buffer = terminal.buffer.active;
  const cursor = buffer.baseY + buffer.cursorY;
  for (let row = cursor + 1; row < buffer.baseY + terminal.rows - 1; row++) {
    const line = buffer.getLine(row)?.translateToString(true);
    if (!line || line.length < terminal.cols - 1 || !/^[─━]+$/u.test(line))
      continue;
    const footer = buffer.getLine(row + 1)?.translateToString(true);
    const label = footer?.match(
      /^ {2}([a-z0-9][\w. -]*?)\s+([a-z]+)(?=\s+[·•]|$)/i,
    );
    if (!label) return;
    return {
      model: label[1].toLowerCase().replaceAll(" ", "-"),
      effort: label[2].toLowerCase(),
    };
  }
}
