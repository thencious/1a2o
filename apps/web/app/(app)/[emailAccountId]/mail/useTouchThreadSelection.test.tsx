/** @vitest-environment jsdom */
import React, { useState } from "react";
import { cleanup, fireEvent, render, act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTouchThreadSelection } from "./useTouchThreadSelection";

(globalThis as { React?: typeof React }).React = React;
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup() {
  vi.useFakeTimers();
  const opened = vi.fn(),
    toggled = vi.fn(),
    checkbox = vi.fn();
  function List() {
    const bind = useTouchThreadSelection();
    const [selecting, setSelecting] = useState(false);
    return (
      <>
        {["one", "two"].map((name) => (
          <div
            key={name}
            {...bind(() => {
              toggled(name);
              setSelecting(true);
            }, selecting)}
          >
            <button type="button" onClick={checkbox}>
              {name} box
            </button>
            <button type="button" onClick={opened}>
              Open {name}
            </button>
            <span>{name}</span>
          </div>
        ))}
      </>
    );
  }
  const view = render(<List />);
  const start = (name: string) =>
    fireEvent.touchStart(view.getByText(name), {
      touches: [{ clientX: 10, clientY: 10 }],
    });
  const end = (name: string) => {
    const el = view.getByText(name);
    fireEvent.touchEnd(el);
    fireEvent.click(el, { detail: 1 });
  };
  const hold = () => act(() => vi.advanceTimersByTime(500));
  return { view, start, end, hold, opened, toggled, checkbox };
}
describe("touch mail selection", () => {
  it("selects once on hold, toggles other rows on tap and leaves controls alone", () => {
    const { view, start, end, hold, toggled, checkbox, opened } = setup();
    start("one");
    hold();
    expect(fireEvent.contextMenu(view.getByText("one"))).toBe(false);
    end("one");
    start("two");
    end("two");
    start("two box");
    hold();
    end("two box");
    expect(toggled.mock.calls).toEqual([["one"], ["two"]]);
    expect(checkbox).toHaveBeenCalledTimes(1);
    start("Open one");
    end("Open one");
    expect(opened).toHaveBeenCalledTimes(1);
  });
  it("keeps ordinary taps, scrolling, cancellation and recycled rows out of selection", () => {
    const { view, start, end, hold, toggled } = setup();
    start("one");
    end("one");
    hold();
    start("two");
    fireEvent.touchMove(view.getByText("two"), {
      touches: [{ clientX: 12, clientY: 50 }],
    });
    hold();
    start("one");
    fireEvent.touchCancel(view.getByText("one"));
    hold();
    start("two");
    view.unmount();
    hold();
    expect(toggled).not.toHaveBeenCalled();
  });
});
