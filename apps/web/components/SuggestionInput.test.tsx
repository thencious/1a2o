/** @vitest-environment jsdom */
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SuggestionInput } from "./SuggestionInput";

vi.stubGlobal("React", React);
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
afterEach(cleanup);
const models = [
  { id: "test/fast", name: "Quick model" },
  { id: "test/long", name: "Detailed model" },
];
function Example({ options = models }: { options?: typeof models }) {
  const [value, setValue] = useState("custom/original");
  return (
    <SuggestionInput
      aria-label="Model"
      options={options}
      value={value}
      onValueChange={setValue}
    />
  );
}

describe("Editable suggestions", () => {
  it("preserves a custom entry through loading, an empty result and dismissal", async () => {
    const form = render(<Example options={[]} />);
    const field = screen.getByRole<HTMLInputElement>("combobox", {
      name: "Model",
    });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: "my/private-id" } });
    form.rerender(<Example />);
    await screen.findByRole("listbox");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field.value).toBe("my/private-id");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
  it("matches display names but inserts the ID only on explicit selection", async () => {
    render(<Example />);
    const field = screen.getByRole<HTMLInputElement>("combobox", {
      name: "Model",
    });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: "detailed" } });
    const option = await screen.findByRole("option");
    expect(field.value).toBe("detailed");
    fireEvent.click(option);
    expect(field.value).toBe("test/long");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
