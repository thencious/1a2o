import { beforeEach, expect, it, vi } from "vitest";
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
