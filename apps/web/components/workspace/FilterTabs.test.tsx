// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FilterTabs } from "./FilterTabs";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function dragFirstTab(reduceMotion = false) {
  vi.stubGlobal("matchMedia", (query: string) =>
    Object.assign(new EventTarget(), {
      matches: query.includes("prefers-reduced-motion") && reduceMotion,
    }),
  );
  const onSelect = vi.fn();
  const onReorder = vi.fn();
  const animate = vi.fn(() => ({ cancel: vi.fn() }));
  const { container } = render(
    <FilterTabs
      splits={["All", "First", "Last"].map((name) => ({
        name,
        id: name,
        reorderable: name !== "All",
        deletable: false,
      }))}
      activeSplitId="First"
      selectedSplitIds={new Set(["First"])}
      onSelect={onSelect}
      onFocus={vi.fn()}
      onNewSplit={vi.fn()}
      canCreateSplits={false}
      onReorder={onReorder}
    />,
  );
  const tabs = () =>
    Array.from(
      container.querySelectorAll<HTMLButtonElement>("[data-split-tab]"),
    );
  for (const tab of tabs()) {
    Object.defineProperties(tab, {
      offsetWidth: { value: 100 },
      offsetHeight: { value: 25 },
      offsetLeft: { get: () => tabs().indexOf(tab) * 100 },
      animate: { value: animate },
    });
  }
  const first = screen.getByRole("button", { name: "First" });
  fireEvent.pointerDown(first, { button: 0, clientX: 110, clientY: 5 });
  fireEvent.pointerMove(window, { clientX: 122, clientY: 5 });
  expect(animate).not.toHaveBeenCalled();
  fireEvent.pointerMove(window, { clientX: 280, clientY: 5 });
  expect(tabs().map((tab) => tab.dataset.splitTab)).toEqual([
    "All",
    "Last",
    "First",
  ]);
  return { onSelect, onReorder, animate, first, tabs };
}

it("moves only displaced tabs and commits the saved order without selecting the dragged tab", () => {
  const { onSelect, onReorder, animate, first } = dragFirstTab();
  expect(animate).toHaveBeenCalledTimes(2);
  fireEvent.pointerUp(window);
  fireEvent.click(first);
  expect(onReorder).toHaveBeenCalledExactlyOnceWith(["Last", "First"]);
  expect(onSelect).not.toHaveBeenCalled();
  expect(document.body.style.cursor).toBe("");
});

it("supports drag and Escape without motion or a saved change", () => {
  const { onReorder, animate, tabs } = dragFirstTab(true);
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.pointerUp(window);
  expect(tabs().map((tab) => tab.dataset.splitTab)).toEqual([
    "All",
    "First",
    "Last",
  ]);
  expect(animate).not.toHaveBeenCalled();
  expect(onReorder).not.toHaveBeenCalled();
  expect(document.body.style.cursor).toBe("");
});
