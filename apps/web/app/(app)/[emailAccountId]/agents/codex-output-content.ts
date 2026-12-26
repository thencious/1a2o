import type { CodexItem, CodexPart } from "./CodexOutput";
import { localFile, mediaKind } from "./artifact-files";

// MCP, dynamic tools and Responses function calls use different wire shapes.
// Normalize them once so moving an action into history never hides its media.
function normalizePart(part: CodexPart): CodexPart {
  if (part.imageRef) return part;
  switch (part.type) {
    case "input_image":
    case "inputImage":
      return { type: "image", url: part.image_url ?? part.imageUrl };
    case "input_audio":
    case "inputAudio":
      return { type: "audio", url: part.audio_url ?? part.audioUrl };
    default:
      return part;
  }
}

export function attachmentPath(part: CodexPart) {
  return part.path || part.text?.match(/^Attached file: ([^\r\n]+)$/)?.[1];
}

function hasPreview(part: CodexPart) {
  if (part.imageRef) return true;
  if (
    /^(?:local)?(?:image|audio|video)$/i.test(part.type) &&
    (part.url || part.path || (part.data && part.mimeType))
  )
    return true;
  const path = attachmentPath(part);
  return !!(path && localFile(path) && mediaKind(path));
}

export function toolContent(item: CodexItem) {
  const content =
    item.contentItems ??
    item.output ??
    (typeof item.result === "object" ? item.result?.content : undefined);
  const log: CodexPart[] = [];
  const previews: CodexPart[] = [];
  if (typeof content === "string") {
    if (content) log.push({ type: "text", text: content });
  } else if (Array.isArray(content)) {
    for (const raw of content) {
      if (
        !raw ||
        typeof raw.type !== "string" ||
        raw.type === "encrypted_content"
      )
        continue;
      const part = normalizePart(raw);
      (hasPreview(part) ? previews : log).push(part);
    }
  }
  return { log, previews };
}

// Bound work for each streaming update, even when a command has printed MBs.
export function actionExcerpt(
  item: CodexItem,
  command = item.command,
  parts = toolContent(item).log,
) {
  const output = (
    item.aggregatedOutput || parts.findLast((part) => part.text?.trim())?.text
  )
    ?.slice(-1000)
    .trimEnd();
  if (output) {
    const lastBreak = Math.max(
      output.lastIndexOf("\n"),
      output.lastIndexOf("\r"),
    );
    return output.slice(lastBreak + 1).trimStart();
  }
  const text =
    item.progress ||
    command ||
    item.summary?.at(-1) ||
    item.changes?.[0]?.path ||
    item.action?.url ||
    item.query ||
    item.action?.queries?.join(", ") ||
    item.action?.query ||
    (item.arguments != null ? JSON.stringify(item.arguments) : "");
  return text
    .slice(0, 1000)
    .trim()
    .split(/[\r\n]/, 1)[0];
}

type TurnRow =
  | { kind: "message"; item: CodexItem }
  | { kind: "running"; item: CodexItem }
  | { kind: "completed"; items: CodexItem[] }
  | { kind: "previews"; id: string; parts: CodexPart[] };

export function turnOutputRows(items: CodexItem[], running: boolean) {
  const rows: TurnRow[] = [];
  for (const item of items) {
    if (item.type === "reasoning" && !item.summary?.some((line) => line.trim()))
      continue;
    const prose =
      item.type === "agentMessage" || item.type === "plan" || !!item.review;
    if (prose && !(item.text ?? item.review)?.trim()) continue;
    if (
      prose ||
      item.type === "userMessage" ||
      (item.type === "imageGeneration" &&
        (item.imageRef ||
          item.savedPath ||
          (typeof item.result === "string" && item.result))) ||
      (item.type === "imageView" && item.path)
    ) {
      rows.push({ kind: "message", item });
      continue;
    }

    if (activityState(item, running) === "running") {
      rows.push({ kind: "running", item });
    } else {
      const previous = rows.at(-1);
      if (previous?.kind === "completed") previous.items.push(item);
      else rows.push({ kind: "completed", items: [item] });
    }

    // A tool can produce both a log and media. Its log belongs with the
    // preceding actions, but its previews stay visible and start a new section.
    const { previews } = toolContent(item);
    if (previews.length)
      rows.push({ kind: "previews", id: item.id, parts: previews });
  }
  return rows;
}

// Steering a running turn can add another user message. Each prompt needs
// its own scroll boundary so the next one pushes it out, even within a turn.
export function promptSections(rows: TurnRow[]) {
  const sections: { prompt?: CodexItem; output: TurnRow[] }[] = [];
  for (const row of rows) {
    if (row.kind === "message" && row.item.type === "userMessage") {
      sections.push({ prompt: row.item, output: [] });
    } else {
      const section = sections.at(-1);
      if (section) section.output.push(row);
      else sections.push({ output: [row] });
    }
  }
  return sections;
}

export function activityState(item: CodexItem, running: boolean) {
  if (
    item.error ||
    item.failure ||
    (item.exitCode != null && item.exitCode !== 0) ||
    ["failed", "declined", "interrupted"].includes(item.status ?? "")
  )
    return "failed";
  if (
    running &&
    item.streaming !== false &&
    (item.streaming || item.status === "inProgress")
  )
    return "running";
  return "finished";
}
