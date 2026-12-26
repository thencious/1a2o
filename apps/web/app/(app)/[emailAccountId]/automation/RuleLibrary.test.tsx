/** @vitest-environment jsdom */
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { RuleLibrary } from "./RuleLibrary";
import { WorkflowEditor } from "./WorkflowEditor";
import { commandDefaults } from "@/utils/automation/workspace";
import type { EditorRule } from "@/utils/automation/rule-editor";

vi.stubGlobal("React", React);
vi.mock("../assistant/RuleDialog", () => ({ RuleDialog: () => null }));
vi.mock("./ActionList", () => ({ ActionList: () => null }));
afterEach(cleanup);

it("opens only the chosen example as a fresh unsaved draft and preserves its rank through search", async () => {
  const edit = vi.fn();
  render(
    <RuleLibrary
      domain="mail"
      mailboxId="sandbox"
      edit={edit}
      busy={false}
      missing={[]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Sample automations/ }));
  const list = await screen.findByRole("list", { name: "Ranked examples" });
  expect(list.children).toHaveLength(100);
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "#100" } });
  expect(list.children).toHaveLength(1);
  expect(list.textContent).toContain("100");
  fireEvent.change(search, { target: { value: "/chase" } });
  fireEvent.click(screen.getByRole("button", { name: "Timers" }));
  expect(list.children).toHaveLength(1);
  fireEvent.click(within(list).getByRole("button", { current: true }));
  expect(edit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Use sample" }));
  expect(edit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      trigger: "mail.timer",
      setup: expect.objectContaining({
        trigger: "mail.command",
        command: "/chase",
      }),
    }),
  );
  const draft: EditorRule = edit.mock.calls[0][0];
  expect(draft.timerId).toBe(draft.setup?.actions[0].timer?.id);
  expect(draft).not.toHaveProperty("example");
});

it("blocks a command collision on the timer setter, then saves the edited pair", async () => {
  const edit = vi.fn();
  const library = render(
    <RuleLibrary domain="messages" edit={edit} busy={false} missing={[]} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Sample automations/ }));
  const list = await screen.findByRole("list", { name: "Ranked examples" });
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "/replysoon" },
  });
  fireEvent.click(within(list).getByRole("button", { current: true }));
  fireEvent.click(screen.getByRole("button", { name: "Use sample" }));
  const draft: EditorRule = edit.mock.calls[0][0];
  library.unmount();
  const save = vi.fn();
  render(
    <WorkflowEditor
      initial={draft}
      editing={false}
      busy={false}
      error=""
      save={save}
      close={vi.fn()}
      rules={commandDefaults}
    />,
  );
  const binding = screen.getByLabelText("Text trigger");
  const submit = screen.getByRole("button", {
    name: "Save",
  }) as HTMLButtonElement;
  expect(submit.disabled).toBe(false);
  fireEvent.change(binding, { target: { value: "/draft" } });
  expect(submit.disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("/draft");
  fireEvent.click(submit);
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(binding, { target: { value: "/remindme" } });
  fireEvent.click(submit);
  expect(save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      timerId: draft.timerId,
      setup: expect.objectContaining({
        trigger: "messages.command",
        command: "/remindme",
      }),
    }),
  );
});

it("requires a real mailbox for this-inbox samples and leaves all-inbox samples available", async () => {
  const edit = vi.fn();
  const { rerender } = render(
    <RuleLibrary domain="mail" edit={edit} busy={false} missing={[]} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Sample automations/ }));
  const search = await screen.findByRole("searchbox");
  const use = screen.getByRole("button", {
    name: "Use sample",
  }) as HTMLButtonElement;
  expect(use.disabled).toBe(false);
  fireEvent.change(search, {
    target: { value: "Collect my outbound estimates" },
  });
  expect(use.disabled).toBe(true);
  fireEvent.click(use);
  expect(edit).not.toHaveBeenCalled();
  rerender(
    <RuleLibrary
      domain="mail"
      mailboxId="mailbox"
      edit={edit}
      busy={false}
      missing={[]}
    />,
  );
  expect(use.disabled).toBe(false);
  fireEvent.click(use);
  expect(edit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ trigger: "mail.inbox", mailboxId: "mailbox" }),
  );
});

it("shows both mail alternatives with their own exclusions and opens one editable copy", async () => {
  const edit = vi.fn();
  render(
    <RuleLibrary
      domain="mail"
      busy={false}
      edit={edit}
      missing={[]}
      mailboxId="open-inbox"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Sample automations/ }));
  fireEvent.change(await screen.findByRole("searchbox"), {
    target: { value: "sent email ticket" },
  });
  const list = screen.getByRole("list", { name: "Ranked examples" });
  expect(list.children).toHaveLength(1);
  fireEvent.click(within(list).getByRole("button", { current: true }));
  expect(
    screen.getByRole("button", { name: "Explain New email · All inboxes" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Explain Sent email · All inboxes" }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "Explain OR" })).toBeTruthy();
  expect(screen.getAllByText(/AND NOT.*Closed/)).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Use sample" }));
  expect(edit).toHaveBeenCalledTimes(1);
  const draft: EditorRule = edit.mock.calls[0][0];
  expect(draft.trigger).toBe("mail.received");
  expect(draft.mailboxId).toBeUndefined();
  expect(draft.filters).toHaveLength(2);
  expect(draft.filters[1].join).toBe("andNot");
  expect(draft.orTriggers).toEqual([
    { trigger: "mail.sent", filters: draft.filters },
  ]);
  expect(draft.actions).toHaveLength(1);
});
