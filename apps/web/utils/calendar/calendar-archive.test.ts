// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { previouslyHiddenCalendarIds } from "./calendar-archive";

const key = "inbox-zero-visible-calendars";

describe("initial calendar visibility", () => {
  afterEach(() => localStorage.removeItem(key));

  it("keeps previously unchecked IDs without changing the original preference", () => {
    const saved = '["work","team","work"]';
    localStorage.setItem(key, saved);
    expect(previouslyHiddenCalendarIds()).toEqual(new Set(["work", "team"]));
    expect(localStorage.getItem(key)).toBe(saved);
  });

  it.each([
    "garbage",
    '["work",false]',
    "null",
  ])("does not hide calendars based on invalid preferences (%s)", (saved) => {
    localStorage.setItem(key, saved);
    expect(previouslyHiddenCalendarIds().size).toBe(0);
  });
});
