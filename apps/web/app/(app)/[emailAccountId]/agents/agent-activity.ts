import type { Terminal } from "@xterm/xterm";
import type { CodexItem } from "./CodexOutput";

export type AgentActivity = {
  itemId?: string;
  label: string;
  detail?: string;
  elapsed?: string;
  startedAt?: number;
};

export function terminalActivity(
  terminal: Terminal,
): AgentActivity | undefined {
  const buffer = terminal.buffer.active;
  const line = (row: number) =>
    buffer.getLine(row)?.translateToString(true).trim() ?? "";
  // Only inspect the footer immediately above the editable prompt, even while
  // the user scrolls through older terminal output.
  let prompt = buffer.baseY + buffer.cursorY;
  while (prompt >= buffer.baseY && !/^›(?: |$)/u.test(line(prompt))) prompt--;
  if (prompt < buffer.baseY) return;
  let detail: string | undefined;
  for (let row = prompt - 1; row >= Math.max(buffer.baseY, prompt - 8); row--) {
    const value = line(row);
    if (!value || /^[─━]+$/u.test(value)) continue;
    if (value.startsWith("└") && !detail) {
      detail = value.slice(1).trim();
      continue;
    }
    const status = value.match(
      /^(?:[•·◦⠁-⣿]\s*)?(.+?)\s+\(((?:\d+(?:ms|[hms])\s*)+)(?:[•·)\s…]|$)/u,
    );
    if (status) return { label: status[1], elapsed: status[2].trim(), detail };
    return;
  }
}

export function turnActivity(items: CodexItem[], step?: string): AgentActivity {
  const item = items.findLast(
    (item) =>
      item.streaming !== false &&
      (item.status === "inProgress" || item.streaming) &&
      [
        "commandExecution",
        "mcpToolCall",
        "dynamicToolCall",
        "fileChange",
        "webSearch",
        "collabAgentToolCall",
      ].includes(item.type),
  );
  if (!item) return { label: step || "Working…" };
  const startedAt = item.startedAtMs ?? undefined;
  if (item.type === "commandExecution") {
    const waiting =
      item.waitingForTerminal ?? item.source === "unifiedExecInteraction";
    const command =
      item.command ||
      (item.processId &&
        items.findLast(
          (other) => other.processId === item.processId && other.command,
        )?.command);
    return {
      itemId: item.id,
      label: waiting ? "Waiting for background terminal" : "Running command",
      detail: command || undefined,
      startedAt,
    };
  }
  const labels: Record<string, string> = {
    fileChange: "Editing files",
    webSearch: "Searching the web",
    collabAgentToolCall: "Working with agents",
  };
  return {
    itemId: item.id,
    label: item.progress || labels[item.type] || item.tool || "Calling tool",
    startedAt,
  };
}
