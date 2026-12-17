import { GFM, parser } from "@lezer/markdown";

const markdown = parser.configure(GFM);

export function uncheckedItems(text: string) {
  if (!text.includes("[ ]")) return [];
  const tasks = new Set<string>();
  markdown.parse(text).iterate({
    enter(node) {
      if (node.name !== "Task") return;
      const marker = node.node.getChild("TaskMarker");
      if (!marker || text.slice(marker.from, marker.to) !== "[ ]") return;
      const title = text.slice(marker.to, node.to).replace(/\s+/g, " ").trim();
      if (title) tasks.add(title);
    },
  });
  return [...tasks];
}
