const groups = [
  [
    ["heading", "Headings"],
    ["bold", "Bold"],
    ["italic", "Italic"],
  ],
  [
    ["ul", "Unordered list"],
    ["ol", "Ordered list"],
    ["task", "Task"],
  ],
  [
    ["link", "Insert link"],
    ["code", "Inline code"],
    ["quote", "Blockquote"],
    ["table", "Insert table"],
  ],
] as const;

export function createEditorToolbar(run: (command: string) => void) {
  const toolbar = document.createElement("div");
  toolbar.className = "editor-toolbar";
  toolbar.setAttribute("role", "group");
  toolbar.setAttribute("aria-label", "Markdown formatting");
  for (const commands of groups) {
    if (toolbar.childElementCount) {
      const divider = document.createElement("span");
      divider.className = "editor-divider";
      toolbar.append(divider);
    }
    const group = document.createElement("div");
    group.className = "editor-group";
    for (const [command, label] of commands) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `editor-tool ${command}`;
      button.title = label;
      button.setAttribute("aria-label", label);
      // Keep the original text selection while the pointer is over a tool.
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => run(command));
      group.append(button);
    }
    toolbar.append(group);
  }
  return toolbar;
}
