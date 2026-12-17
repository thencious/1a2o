// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useListSelection } from "@/hooks/useListSelection";
import { CombineMenu } from "./CombineMenu";

afterEach(cleanup);

function Directory({ combine }: { combine: (ids: string[]) => void }) {
  const [current, setCurrent] = useState<string>();
  const { selectedIds, rowProps } = useListSelection();
  return (
    <CombineMenu
      label="Combine"
      disabled={selectedIds.size < 2}
      onCombine={() => combine([...selectedIds])}
    >
      {["A", "B", "C"].map((id) => (
        <button
          type="button"
          key={id}
          {...rowProps(id, current, () => setCurrent(id))}
        >
          <span>{id}</span>
        </button>
      ))}
    </CombineMenu>
  );
}

it("previews Ctrl-clicked rows and combines the same selection when right-clicking a row's text", async () => {
  const combine = vi.fn();
  render(<Directory combine={combine} />);
  fireEvent.click(screen.getByText("A"));
  fireEvent.click(screen.getByText("B"), { ctrlKey: true });
  expect(screen.getByRole("button", { current: true }).textContent).toBe("B");
  expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(2);
  expect(fireEvent.contextMenu(screen.getByText("A"))).toBe(false);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Combine" }));
  expect(combine).toHaveBeenCalledWith(["A", "B"]);
});

it("right-clicking an unselected row cannot combine an unrelated previous selection", async () => {
  const combine = vi.fn();
  render(<Directory combine={combine} />);
  fireEvent.click(screen.getByText("A"));
  fireEvent.click(screen.getByText("B"), { metaKey: true });
  fireEvent.contextMenu(screen.getByText("C"));
  const command = await screen.findByRole("menuitem", { name: "Combine" });
  expect(command.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(command);
  expect(combine).not.toHaveBeenCalled();
});
