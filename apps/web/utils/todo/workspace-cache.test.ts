// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const script = readFileSync(
  resolve(process.cwd(), "public/open-todo-zero/workspace-runtime.js"),
  "utf8",
);
const runtime = new Function(
  "window",
  `${script}\nreturn window.WorkspaceRuntime;`,
)({
  addEventListener: vi.fn(),
});
const snapshot = {
  workspace: "tasks",
  revision: "host",
  tasks: [{ id: "task" }],
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("phone workspace snapshots", () => {
  it("scopes the request and refuses a response belonging to the other editor", async () => {
    const request = vi
      .fn()
      .mockResolvedValue(Response.json({ ...snapshot, workspace: "notes" }));
    vi.stubGlobal("fetch", request);
    await expect(runtime.fetchSnapshot("tasks")).rejects.toThrow(
      "Invalid tasks snapshot",
    );
    expect(request).toHaveBeenCalledWith(
      "/api/user/todo/state?workspace=tasks",
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(localStorage.length).toBe(0);
  });
  it("heals an old Android cache seeded from Notes without turning notes into recovered tasks", () => {
    const { tasks, notes } = runtime.storage;
    const note = { id: "n", title: "Note", notes: "# Note", createdAt: 123 };
    for (const store of [tasks, notes]) {
      localStorage.setItem(store.baseline, JSON.stringify([note]));
      localStorage.setItem(store.revision, "revision-of-notes");
    }
    localStorage.setItem(
      tasks.key,
      JSON.stringify([
        {
          ...note,
          priority: "important",
          order: 0,
          estimatedSeconds: null,
          confirmedTitle: note.title,
          updatedAt: 1234,
        },
      ]),
    );
    localStorage.setItem(tasks.dirty, "true");
    expect(runtime.seedCleanCopy("tasks", snapshot)).toBe(true);
    expect(JSON.parse(localStorage.getItem(tasks.key) ?? "[]")).toEqual(
      snapshot.tasks,
    );
    expect(localStorage.getItem(tasks.dirty)).toBeNull();
    expect(localStorage.getItem(notes.baseline)).toBe(JSON.stringify([note]));
    expect(localStorage.getItem(notes.revision)).toBe("revision-of-notes");
  });

  it("retains genuine offline edits if the old task cache also contains a misrouted note", () => {
    const { tasks, notes } = runtime.storage;
    const note = { id: "n", title: "Note", notes: "# Note" };
    const added = { id: "new", title: "Offline task" };
    for (const store of [tasks, notes]) {
      localStorage.setItem(store.baseline, JSON.stringify([note]));
      localStorage.setItem(store.revision, "revision-of-notes");
    }
    localStorage.setItem(tasks.key, JSON.stringify([note, added]));
    localStorage.setItem(tasks.dirty, "true");
    expect(runtime.seedCleanCopy("tasks", snapshot)).toBe(false);
    expect(JSON.parse(localStorage.getItem(tasks.key) ?? "[]")).toEqual([
      added,
    ]);
    expect(localStorage.getItem(tasks.dirty)).toBe("true");
    expect(localStorage.getItem(tasks.baseline)).toBe("[]");
    expect(localStorage.getItem(tasks.revision)).not.toBe("host");
  });

  it("refreshes an empty startup cache without dirtying it or changing the other tab", () => {
    const { tasks, notes } = runtime.storage;
    localStorage.setItem(tasks.key, "[]");
    localStorage.setItem(tasks.baseline, "[]");
    localStorage.setItem(notes.key, '[{"id":"note"}]');
    expect(runtime.seedCleanCopy("tasks", snapshot)).toBe(true);
    expect(localStorage.getItem(tasks.key)).toBe(
      JSON.stringify(snapshot.tasks),
    );
    expect(localStorage.getItem(tasks.baseline)).toBe(
      JSON.stringify(snapshot.tasks),
    );
    expect(localStorage.getItem(tasks.revision)).toBe("host");
    expect(localStorage.getItem(tasks.dirty)).toBeNull();
    expect(localStorage.getItem(notes.key)).toBe('[{"id":"note"}]');
  });
  it.each([
    "tasks",
    "notes",
  ])("preserves offline changes and deletions in %s even before a dirty flag is set", (workspace) => {
    const { key, baseline, dirty } = runtime.storage[workspace];
    localStorage.setItem(baseline, '[{"id":"original"}]');
    for (const value of ['[{"id":"edited"}]', "[]"]) {
      localStorage.setItem(key, value);
      expect(runtime.seedCleanCopy(workspace, { ...snapshot, workspace })).toBe(
        false,
      );
      expect(localStorage.getItem(key)).toBe(value);
    }
    localStorage.setItem(dirty, "true");
    localStorage.setItem(baseline, "[]");
    expect(runtime.seedCleanCopy(workspace, { ...snapshot, workspace })).toBe(
      false,
    );
    expect(localStorage.getItem(key)).toBe("[]");
  });
});
