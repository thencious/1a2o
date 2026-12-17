/** @vitest-environment jsdom */
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CodexArtifact } from "./CodexArtifact";
import { CodexMedia } from "./CodexMedia";
import { CodexArtifactContext } from "./artifact-files";

const revoke = vi.fn();
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      private readonly onChange: (
        entries: { isIntersecting: boolean }[],
      ) => void;
      constructor(onChange: (entries: { isIntersecting: boolean }[]) => void) {
        this.onChange = onChange;
      }
      observe() {
        this.onChange([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL() {
        return "blob:media";
      }
      static revokeObjectURL = revoke;
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([
  ["draft.png", "image/png", "img"],
  ["lesson.webm", "video/webm", "video"],
  ["recording.wav", "audio/wav", "audio"],
  ["handout.pdf", "application/pdf", "object"],
])("opens a preview of %s without exposing the directory and releases it on unmount", async (name, mime, element) => {
  const path = `C:\\private folder\\${name}`;
  const read = vi.fn(async () => ({ name, mime, data: "YQ==" }));
  const openFolder = vi.fn(async () => {});
  const view = render(
    <CodexArtifactContext.Provider value={{ read, openFolder }}>
      <CodexArtifact path={path} label={path} inlineMedia />
    </CodexArtifactContext.Provider>,
  );
  const button = await screen.findByRole("button", { name: `Preview ${name}` });
  expect(document.body.innerHTML).not.toContain("private folder");
  expect(screen.queryByText(/Download/)).toBeNull();
  expect(openFolder).not.toHaveBeenCalled();
  fireEvent.click(button);
  const dialog = screen.getByRole("dialog");
  expect(dialog.querySelector(element)).toBeTruthy();
  expect(
    within(dialog)
      .getByRole("link", { name: `Download ${name}` })
      .getAttribute("download"),
  ).toBe(name);
  expect(document.body.innerHTML).not.toContain("private folder");
  fireEvent.click(within(dialog).getByRole("button", { name: "Open folder" }));
  expect(openFolder).toHaveBeenCalledWith(path);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("button", { name: "Close preview" }));
  expect(read).toHaveBeenCalledTimes(1);
  expect(revoke).not.toHaveBeenCalled();
  view.unmount();
  expect(revoke).toHaveBeenCalledWith("blob:media");
});

it("reserves folder access for files with a local reference", () => {
  const openFolder = vi.fn();
  render(
    <CodexArtifactContext.Provider value={{ read: vi.fn(), openFolder }}>
      <CodexMedia
        name="Pasted image"
        src="data:image/png;base64,YQ=="
        kind="image"
      />
    </CodexArtifactContext.Provider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Preview Pasted image" }));
  expect(screen.queryByRole("button", { name: "Open folder" })).toBeNull();
  expect(
    screen.getByRole("link", { name: "Download Pasted image" }),
  ).toBeTruthy();
  expect(openFolder).not.toHaveBeenCalled();
});
