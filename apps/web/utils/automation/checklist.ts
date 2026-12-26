import { GFM, parser } from "@lezer/markdown";

const markdown = parser.configure(GFM);

export function checklistEntries(text: string) {
  if (!text.includes("[ ]")) return [];
  const occurrences = new Map<string, number>();
  const tasks: { text: string; occurrence: number }[] = [];
  markdown.parse(text).iterate({
    enter(node) {
      if (node.name !== "Task") return;
      const marker = node.node.getChild("TaskMarker");
      if (!marker || text.slice(marker.from, marker.to) !== "[ ]") return;
      const title = text.slice(marker.to, node.to).replace(/\s+/g, " ").trim();
      if (!title) return;
      const occurrence = occurrences.get(title) ?? 0;
      tasks.push({ text: title, occurrence });
      occurrences.set(title, occurrence + 1);
    },
  });
  return tasks;
}

export function uncheckedItems(text: string) {
  return checklistEntries(text).flatMap((line) =>
    line.occurrence ? [] : [line.text],
  );
}

// A new line with the same text counts once. Editing an unrelated line or
// reordering the list doesn't renumber other titles. Keep existing identities.
export function noteChecklist(id: string, body: string) {
  return checklistEntries(body).map(({ text, occurrence }) => ({
    key: occurrence ? [id, text, occurrence] : [id, text],
    text,
    repeated: occurrence > 0,
  }));
}
