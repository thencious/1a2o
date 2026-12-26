// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(
  resolve(process.cwd(), "public/open-todo-zero/workspace-runtime.js"),
  "utf8",
);

describe("workspace editor loading fallback", () => {
  it.each([
    "missing",
    "throws",
  ])("still edits raw Markdown and preserves actions if the rich editor %s", (mode) => {
    const el = document.createElement("div");
    const actions = document.createElement("div");
    const sourceToggle = document.createElement("button");
    actions.append(sourceToggle);
    const context = {
      WorkspaceMarkdownEditor:
        mode === "missing"
          ? undefined
          : class {
              constructor() {
                el.append("partial editor");
                throw new Error("could not start");
              }
            },
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
    };
    const runtime = new Function(
      "window",
      `${source}\nreturn window.WorkspaceRuntime;`,
    )(context);
    const editor = runtime.createEditor({
      el,
      actions,
      sourceToggle,
      label: "Notes",
    });
    const change = vi.fn();
    editor.on("change", change);
    const original = "# Existing note\n- Keep every word.\n<img src=x>";
    editor.setMarkdown(original);
    const field = el.querySelector("textarea");
    if (!field) throw new Error("Expected a plain Markdown field");
    expect(field.value).toBe(original);
    expect(field.getAttribute("aria-label")).toBe("Notes");
    expect(el.querySelector("img")).toBeNull();
    expect(el.contains(actions)).toBe(true);
    expect(sourceToggle.hidden).toBe(true);
    expect(context.dispatchEvent).toHaveBeenCalledOnce();
    expect(change).not.toHaveBeenCalled();
    editor.setSelection(2, 10);
    expect(editor.getSelection()).toEqual([2, 10]);
    field.value += "\n- [ ] Still a list";
    field.dispatchEvent(new Event("input"));
    expect(change).toHaveBeenCalledOnce();
    expect(editor.getMarkdown()).toEqual(field.value);
  });
});
