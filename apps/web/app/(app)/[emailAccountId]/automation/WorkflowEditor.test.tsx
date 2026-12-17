/** @vitest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { defaultRules, type RuleDomain } from "@/utils/automation/local-rules";
import { asClassifier, workflowValue } from "@/utils/automation/rule-editor";
import { commandDefaults, workflowSchema } from "@/utils/automation/workspace";
import { WorkflowEditor } from "./WorkflowEditor";

vi.stubGlobal("React", React);
vi.mock("../assistant/RuleDialog", () => ({ RuleDialog: () => null }));
vi.mock("./RuleLabel", () => ({ RuleLabel: () => null }));
vi.mock("./ActionPicker", () => ({ ActionPicker: () => null }));
vi.mock("./ActionList", () => ({
  ActionList: ({
    actions,
    onChange,
  }: React.ComponentProps<typeof import("./ActionList").ActionList>) => (
    <button
      type="button"
      onClick={() =>
        onChange(
          [
            ...actions,
            { kind: "notes.create", title: "Summary", text: "{text}" },
          ],
          false,
        )
      }
    >
      Add note
    </button>
  ),
}));

afterEach(cleanup);

it.each<RuleDomain>([
  "messages",
  "calendars",
])("edits the trigger on a saved %s classifier, including subsequent action edits", (domain) => {
  const save = vi.fn();
  const original = asClassifier(domain, defaultRules("messages")[0], 0);
  render(
    <WorkflowEditor
      initial={original}
      editing
      busy={false}
      error=""
      save={save}
      close={vi.fn()}
      rules={domain === "messages" ? commandDefaults : []}
    />,
  );
  const menu = screen.getByRole("combobox", { name: "Trigger" });
  expect((menu as HTMLSelectElement).value).toBe(original.trigger);
  fireEvent.change(menu, { target: { value: `${domain}.command` } });
  const binding = screen.getByLabelText("Text trigger");
  const submit = screen.getByRole("button", {
    name: "Save",
  }) as HTMLButtonElement;
  if (domain === "messages") {
    fireEvent.change(binding, { target: { value: "/draft" } });
    expect(submit.disabled).toBe(true);
  }
  fireEvent.change(binding, { target: { value: "/work" } });
  fireEvent.click(screen.getByRole("button", { name: "Add note" }));
  fireEvent.click(submit);
  expect(save).toHaveBeenCalledTimes(1);
  expect(
    workflowSchema.parse(workflowValue(save.mock.calls[0][0])),
  ).toMatchObject({
    id: original.id,
    name: original.name,
    prompt: original.prompt,
    trigger: `${domain}.command`,
    command: "/work",
    actions: [
      { kind: `${domain}.label`, label: "Business" },
      { kind: "notes.create" },
    ],
  });
});
