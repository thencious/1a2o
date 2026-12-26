// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isSafeToReload,
  registerOpenComposer,
  activateWhenIdle,
} from "./safe-reload";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("safe reload", () => {
  it("blocks every open composer even without focus", () => {
    const closeFirst = registerOpenComposer();
    const closeSecond = registerOpenComposer();
    expect(isSafeToReload()).toBe(false);
    closeFirst();
    expect(isSafeToReload()).toBe(false);
    closeSecond();
    expect(isSafeToReload()).toBe(true);
  });

  it.each([
    "input",
    "textarea",
    "editable",
    "iframe",
  ])("blocks focused %s", (kind) => {
    const element = document.createElement(kind === "editable" ? "div" : kind);
    if (kind === "editable") {
      element.tabIndex = 0;
      Object.defineProperty(element, "isContentEditable", { value: true });
    }
    document.body.append(element);
    element.focus();
    expect(isSafeToReload()).toBe(false);
    element.blur();
    expect(isSafeToReload()).toBe(true);
  });

  it("waits for a hidden window without an open composer and only runs once", () => {
    const activate = vi.fn();
    const cancel = activateWhenIdle(activate);
    const close = registerOpenComposer();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(activate).not.toHaveBeenCalled();
    close();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(activate).not.toHaveBeenCalled();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(activate).toHaveBeenCalledTimes(1);
    cancel();
  });

  it("ignores the hidden state of a page that is unloading", () => {
    const activate = vi.fn();
    const cancel = activateWhenIdle(activate);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    window.dispatchEvent(new Event("pagehide"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(activate).not.toHaveBeenCalled();
    cancel();
  });

  it("resumes background activation after a back-forward cache restore", () => {
    const activate = vi.fn();
    const cancel = activateWhenIdle(activate);
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pageshow"));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(activate).toHaveBeenCalledTimes(1);
    cancel();
  });

  it("leaves visible workspaces alone and supports cancellation", () => {
    const activate = vi.fn();
    const cancel = activateWhenIdle(activate);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(activate).not.toHaveBeenCalled();
    cancel();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(activate).not.toHaveBeenCalled();
  });
});
