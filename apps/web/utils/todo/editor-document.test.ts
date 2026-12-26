import { describe, expect, it } from "vitest";
import { editorDocument } from "./editor-document";

const template =
  '<base href="/open-todo-zero/"><!--INBOX_TODO_BOOTSTRAP--><script src="app.js"></script>';

describe("editorDocument", () => {
  it("loads a matching editor even when a previous worker owns the offline path", () => {
    const html = editorDocument(template, 25, {});
    expect(html).toContain('<base href="/workspace-editor/25/">');
    expect(html).not.toContain("/open-todo-zero/");
  });

  it("can open tasks with literal replacement syntax and HTML in their notes", () => {
    const tasks = [
      { title: "Test $& $' $` $$", notes: "</script><p>hello</p>" },
    ];
    const html = editorDocument(template, 25, { tasks });
    const json = html.match(/id="inbox-todo-bootstrap">(.+?)<\/script>/)?.[1];
    expect(json).toBeDefined();
    expect(json).not.toContain("<");
    expect(JSON.parse(json ?? "")).toEqual({ tasks });
  });
});
