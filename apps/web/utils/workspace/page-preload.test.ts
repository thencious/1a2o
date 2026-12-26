import { describe, expect, it, vi } from "vitest";
import { pagePreload } from "./page-preload";

type Page = { cursor: string | number | null; items: number[] };

function preload(pages?: Page[], busy = false) {
  const setSize = vi.fn();
  return {
    ...pagePreload(pages, busy, setSize, (page) => page.cursor),
    setSize,
  };
}

describe("scroll page requests", () => {
  it("follows an empty filtered page and retries the same uncommitted page", () => {
    const page = preload([
      { cursor: "a", items: [1] },
      { cursor: "b", items: [] },
    ]);
    expect(page.next).toBe("b");
    page.onLoad();
    page.onLoad();
    expect(page.setSize.mock.calls).toEqual([[3], [3]]);
  });

  it("stops on a cursor cycle even when it spans multiple pages", () => {
    const pages = ["a", "b", "c", "a"].map((cursor) => ({ cursor, items: [] }));
    expect(preload(pages).next).toBeUndefined();
  });

  it("distinguishes a numeric zero cursor from the start and end of the feed", () => {
    expect(preload().next).toBeUndefined();
    expect(preload([{ cursor: null, items: [1] }]).next).toBeNull();
    const loading = preload([{ cursor: 0, items: [] }], true);
    expect(loading.next).toBe(0);
    expect(loading.busy).toBe(true);
  });
});
