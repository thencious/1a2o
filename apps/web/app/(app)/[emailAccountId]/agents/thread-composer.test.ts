import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  loadComposer,
  saveComposer,
  terminalDraftSignature,
} from "./conversation-drafts";
import { ThreadComposer } from "./thread-composer";

vi.mock("./conversation-drafts", async (original) => ({
  ...(await original<typeof import("./conversation-drafts")>()),
  loadComposer: vi.fn(),
  saveComposer: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(saveComposer).mockResolvedValue();
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("sessionStorage", memoryStorage());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("leaves typing in the native field until the user pauses", async () => {
  vi.useFakeTimers();
  const document = new ThreadComposer("typing", vi.fn());
  await document.load();
  const changed = vi.fn();
  document.subscribe(changed);
  const input = { value: "" };
  for (const char of "hello  world") {
    input.value += char;
    document.stageInput(input);
    await vi.advanceTimersByTimeAsync(40);
  }
  expect(changed).not.toHaveBeenCalled();
  expect(saveComposer).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(500);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(document.snapshot().draft.text).toBe("hello  world");
  expect(saveComposer).toHaveBeenCalledTimes(1);
});

it("checkpoints uninterrupted typing and ignores a stale terminal repaint", async () => {
  vi.useFakeTimers();
  const document = new ThreadComposer("long-prompt", vi.fn());
  await document.load();
  const input = { value: "" };
  for (let i = 0; i < 20; i++) {
    input.value += "a";
    document.stageInput(input);
    await vi.advanceTimersByTimeAsync(100);
  }
  expect(saveComposer).toHaveBeenCalledTimes(1);
  expect(document.snapshot().draft.text).toBe(input.value);
  input.value += " final edit";
  document.stageInput(input);
  await document.observe("old CLI text", false, "old CLI text");
  expect(document.flushInput().text).toBe(input.value);
  await vi.advanceTimersByTimeAsync(2500);
  expect(document.snapshot().draft.text).toBe(input.value);
});

it("flushes the last character on handoff and never lets a late send clear newer typing", async () => {
  vi.useFakeTimers();
  const document = new ThreadComposer("typing", vi.fn());
  await document.load();
  const input = { value: "send now" };
  document.stageInput(input);
  const submitted = document.flushInput();
  expect(submitted.text).toBe("send now");
  input.value = "next unsent prompt";
  document.stageInput(input);
  document.setDraft((old) =>
    old === submitted ? { text: "", files: [] } : old,
  );
  expect(document.snapshot().draft.text).toBe("next unsent prompt");
  await vi.advanceTimersByTimeAsync(500);
  expect(saveComposer).toHaveBeenCalledTimes(2);
});

it("keeps native typing when attaching files and cancels pending saves on clear", async () => {
  vi.useFakeTimers();
  const document = new ThreadComposer("typing", vi.fn());
  await document.load();
  const input = { value: "first" };
  document.stageInput(input);
  document.setDraft((draft) => ({
    ...draft,
    files: [{ kind: "file", name: "report.txt" }],
  }));
  expect(document.snapshot().draft.text).toBe("first");
  expect(saveComposer).toHaveBeenCalledTimes(1);
  input.value = "second";
  document.stageInput(input);
  document.setDraft((draft) => ({ ...draft, text: "" }));
  await vi.advanceTimersByTimeAsync(500);
  expect(saveComposer).toHaveBeenCalledTimes(2);
  expect(document.snapshot().draft).toMatchObject({
    text: "",
    files: [{ name: "report.txt" }],
  });
});

it("keeps Chat in charge across a reload, even when the CLI replays different text", async () => {
  const first = new ThreadComposer("thread", vi.fn());
  await first.load();
  first.setDraft({ text: "Unsent in Chat", files: [] });
  await vi.waitFor(() => expect(saveComposer).toHaveBeenCalled());
  vi.mocked(loadComposer).mockResolvedValue(
    vi.mocked(saveComposer).mock.calls[0][1],
  );
  const reloaded = new ThreadComposer("thread", vi.fn());
  await reloaded.observe(
    "old terminal snapshot",
    false,
    "old terminal snapshot",
  );
  expect(reloaded.snapshot()).toMatchObject({
    draft: { text: "Unsent in Chat" },
    earlier: ["old terminal snapshot"],
  });
  await reloaded.observe("new CLI input", true, "new CLI input");
  expect(reloaded.snapshot().draft.text).toBe("new CLI input");
});

it("recovers the last edit when a refresh interrupts the database write", async () => {
  const files = [{ name: "notes.txt", kind: "file" }];
  const queue = [{ text: "Queued", files: [] }];
  vi.mocked(loadComposer).mockResolvedValue({
    version: 4,
    draft: { text: "before", files },
    queue,
    earlier: ["older"],
  });
  vi.mocked(saveComposer).mockReturnValueOnce(new Promise(() => {}));
  const first = new ThreadComposer("thread", vi.fn());
  await first.load();
  first.setDraft((draft) => ({ ...draft, text: "after\n  last character!" }));
  const refreshed = new ThreadComposer("thread", vi.fn());
  await refreshed.load();
  expect(refreshed.snapshot()).toMatchObject({
    draft: { text: "after\n  last character!", files },
    queue,
    paused: true,
    earlier: ["older"],
  });
  expect(saveComposer).toHaveBeenLastCalledWith(
    "thread",
    expect.objectContaining({
      draft: refreshed.snapshot().draft,
    }),
  );
});

it("does not let an earlier save clear a newer pending edit or leak it to another thread", async () => {
  const firstSave = Promise.withResolvers<void>();
  vi.mocked(saveComposer)
    .mockReturnValueOnce(firstSave.promise)
    .mockReturnValueOnce(new Promise(() => {}));
  const first = new ThreadComposer("thread", vi.fn());
  await first.load();
  first.setDraft({ text: "first", files: [] });
  first.setDraft({ text: "second", files: [] });
  firstSave.resolve();
  await firstSave.promise;
  const other = new ThreadComposer("another-thread", vi.fn());
  await other.load();
  expect(other.snapshot().draft.text).toBe("");
  const refreshed = new ThreadComposer("thread", vi.fn());
  await refreshed.load();
  expect(refreshed.snapshot().draft.text).toBe("second");
});

it("remembers an intentional clear across a refresh and stale CLI replay", async () => {
  vi.mocked(loadComposer).mockResolvedValue({
    version: 4,
    draft: {
      text: "already sent",
      files: [{ name: "old file", kind: "file" }],
    },
  });
  vi.mocked(saveComposer).mockReturnValueOnce(new Promise(() => {}));
  const first = new ThreadComposer("thread", vi.fn());
  await first.load();
  first.setDraft({ text: "", files: [] });
  const refreshed = new ThreadComposer("thread", vi.fn());
  await refreshed.observe("already sent", false, "already sent");
  expect(refreshed.snapshot().draft).toEqual({ text: "", files: [] });
});

it("uses the window's recovery copy when the local cache is full and removes it after commit", async () => {
  vi.stubGlobal("localStorage", {
    ...memoryStorage(),
    setItem() {
      throw new Error("Quota exceeded");
    },
  });
  vi.mocked(saveComposer).mockReturnValueOnce(new Promise(() => {}));
  const first = new ThreadComposer("thread", vi.fn());
  await first.load();
  first.setDraft({ text: "last change", files: [] });
  const refreshed = new ThreadComposer("thread", vi.fn());
  await refreshed.load();
  expect(refreshed.snapshot().draft.text).toBe("last change");
  // A subsequent load with no stored record shouldn't find a second copy.
  const cleared = new ThreadComposer("thread", vi.fn());
  await cleared.load();
  expect(cleared.snapshot().draft.text).toBe("");
});

it("recovers pending text without writing over a record it could not read", async () => {
  vi.mocked(saveComposer).mockReturnValueOnce(new Promise(() => {}));
  const first = new ThreadComposer("thread", vi.fn());
  await first.load();
  first.setDraft({ text: "pending", files: [] });
  vi.mocked(loadComposer).mockRejectedValueOnce(new Error("Unavailable"));
  const onError = vi.fn();
  const refreshed = new ThreadComposer("thread", onError);
  await refreshed.load();
  expect(refreshed.snapshot().draft.text).toBe("pending");
  expect(onError).toHaveBeenCalled();
  expect(saveComposer).toHaveBeenCalledTimes(1);
});

it("warns when an interrupted save replaced a file with another of the same name", async () => {
  const original = {
    kind: "path",
    name: "a.txt",
    path: "/first/a.txt",
  } as const;
  vi.mocked(loadComposer).mockResolvedValue({
    version: 4,
    draft: { text: "old", files: [original] },
  });
  vi.mocked(saveComposer).mockReturnValueOnce(new Promise(() => {}));
  const first = new ThreadComposer("thread", vi.fn());
  await first.load();
  first.setDraft({
    text: "latest",
    files: [{ ...original, path: "/second/a.txt" }],
  });
  const onError = vi.fn();
  const refreshed = new ThreadComposer("thread", onError);
  await refreshed.load();
  expect(refreshed.snapshot().draft).toEqual({ text: "latest", files: [] });
  expect(onError).toHaveBeenCalled();
});

it("keeps a saved Chat edit when reconnect replays an empty prompt then the previous CLI text", async () => {
  vi.mocked(loadComposer).mockResolvedValue({
    version: 4,
    draft: { text: "revised reply", files: [] },
    earlier: [],
    queue: [],
    terminalSignature: await terminalDraftSignature("original reply"),
  });
  const document = new ThreadComposer("thread", vi.fn());
  await document.observe("", false, "");
  await document.observe("original reply", false, "original reply");
  expect(document.snapshot().draft.text).toBe("revised reply");
});

it("loads a native draft without typing and preserves a concurrent Chat edit", async () => {
  const document = new ThreadComposer("thread", vi.fn());
  await document.observe("first draft", false, "first draft");
  expect(document.snapshot().draft.text).toBe("first draft");
  document.setDraft({ text: "typing in chat", files: [] });
  await document.observe("another native draft", false, "another native draft");
  expect(document.snapshot()).toMatchObject({
    draft: { text: "typing in chat" },
    earlier: ["another native draft"],
  });
});

it("persists an explicit CLI clear without clearing the attachments", async () => {
  const document = new ThreadComposer("thread", vi.fn());
  await document.observe("draft", false, "draft");
  document.setDraft({
    text: "draft",
    files: [{ name: "sketch", kind: "file" }],
  });
  await document.observe("", true, "");
  expect(document.snapshot().draft).toEqual({
    text: "",
    files: [{ name: "sketch", kind: "file" }],
  });
  await vi.waitFor(() =>
    expect(saveComposer).toHaveBeenLastCalledWith(
      "thread",
      expect.objectContaining({ draft: document.snapshot().draft }),
    ),
  );
});

it("consumes a submitted CLI draft across stale repaints, preserving the next command", async () => {
  const composer = new ThreadComposer("thread", vi.fn());
  await composer.observe("first", true, "first");
  composer.terminalSubmitted("first");
  await composer.observe("first", true, "first");
  await composer.observe("", false, "");
  expect(composer.snapshot().draft.text).toBe("");
  await composer.observe("second", true, "second");
  expect(composer.snapshot().draft.text).toBe("second");
});
it("recognizes the CLI acknowledgement after reload and keeps a newer Chat edit", async () => {
  vi.mocked(loadComposer).mockResolvedValue({
    version: 4,
    draft: { text: "sent", files: [] },
    submittedPrompt: "sent",
  });
  const composer = new ThreadComposer("thread", vi.fn());
  await composer.observe("", false, "");
  expect(composer.snapshot().draft.text).toBe("");
  composer.terminalSubmitted("other");
  composer.setDraft({ text: "next", files: [] });
  await composer.observe("", false, "");
  expect(composer.snapshot().draft.text).toBe("next");
});

it("can swap earlier text back and forth without losing attachments or queued messages", async () => {
  const files = [{ name: "notes.txt", kind: "file" }];
  const queue = [{ text: "Send after this", files: [] }];
  vi.mocked(loadComposer).mockResolvedValue({
    version: 4,
    draft: { text: "Current", files },
    earlier: ["First", "Second"],
    queue,
  });
  const composer = new ThreadComposer("thread", vi.fn());
  await composer.load();
  composer.restoreEarlier("Second");
  expect(composer.snapshot()).toMatchObject({
    draft: { text: "Second", files },
    earlier: ["First", "Current"],
    queue,
  });
  composer.restoreEarlier("Current");
  composer.discardEarlier("First");
  expect(composer.snapshot()).toMatchObject({
    draft: { text: "Current", files },
    earlier: ["Second"],
    queue,
  });
  expect(saveComposer).toHaveBeenLastCalledWith(
    "thread",
    expect.objectContaining({ earlier: ["Second"] }),
  );
});

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    setItem: (key: string, value: string) => values.set(key, value),
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => values.delete(key),
  };
}

it("does not save an empty replacement or resurrect discarded text from a stale menu", async () => {
  vi.mocked(loadComposer).mockResolvedValue({
    version: 4,
    draft: { text: "", files: [] },
    earlier: ["First", "Second"],
  });
  const composer = new ThreadComposer("thread", vi.fn());
  await composer.load();
  composer.discardEarlier("First");
  composer.restoreEarlier("First");
  expect(composer.snapshot().draft.text).toBe("");
  composer.restoreEarlier("Second");
  expect(composer.snapshot()).toMatchObject({
    draft: { text: "Second" },
    earlier: [],
  });
});
