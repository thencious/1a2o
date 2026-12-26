/** @vitest-environment jsdom */
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  act,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commandDefaults } from "@/utils/automation/workspace";
import { MessageLaterDialog } from "./MessageLaterDialog";
import { ScheduledMessageRow } from "./ScheduledMessageRow";

vi.stubGlobal("React", React);
let rules = commandDefaults;
const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  consume: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  error: vi.fn(),
  refresh: vi.fn(async () => {}),
}));
vi.mock("@/hooks/useWorkflows", () => ({
  workflowsUrl: "/workflows",
  useWorkflows: () => ({ data: { rules, revision: "rev" } }),
}));
vi.mock("swr", () => ({ useSWRConfig: () => ({ mutate: mocks.refresh }) }));
vi.mock("@/utils/actions/workspace-rules", () => ({
  runManualRuleAction: mocks.run,
  consumeRuleDraftAction: mocks.consume,
}));
vi.mock("@/utils/actions/message-command", () => ({
  scheduleLaterMessageAction: mocks.create,
  updateScheduledMessageAction: mocks.save,
}));
vi.mock("@/components/Toast", () => ({ toastError: mocks.error }));
const message = {
  status: "PENDING",
  id: "scheduled",
  timezone: "UTC",
  failure: null,
  sendAt: new Date(Date.now() + 3_600_000),
  updatedAt: new Date(),
  text: "Original text",
};
const sent = {
  data: {
    outputs: [
      {
        id: "draft-id",
        target: "individual",
        action: "general.input",
        text: "Sounds good. See you there!",
      },
    ],
  },
};
const target = { chatId: "individual", conversationId: "merged" };
function open(mode: "dialog" | "inline", initialText = "") {
  if (mode === "dialog") {
    render(
      <MessageLaterDialog
        {...target}
        initialText={initialText}
        scheduleId={message.id}
        ruleRunId="pending"
        recipient="Lee"
        onScheduled={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
  } else {
    render(
      <ScheduledMessageRow
        {...target}
        message={message}
        onSave={vi.fn()}
        onRemove={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit scheduled message: Original text",
      }),
    );
  }
  const field = screen.getByRole("textbox", {
    name: mode === "dialog" ? "Message" : "Scheduled message text",
  }) as HTMLTextAreaElement;
  expect(field.hasAttribute("data-slash-ignore")).toBe(true);
  return field;
}
beforeEach(() => {
  vi.clearAllMocks();
  rules = commandDefaults;
  mocks.run.mockResolvedValue(sent);
  mocks.create.mockResolvedValue({ data: message });
  mocks.save.mockResolvedValue({ data: message });
});
afterEach(cleanup);

it.each([
  "dialog",
  "inline",
] as const)("uses the saved input rule in the %s and requires a second, explicit confirmation", async (mode) => {
  const field = open(mode);
  fireEvent.change(field, { target: { value: "/draft keep it brief" } });
  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
  expect(mocks.run).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => expect(field.value).toBe(sent.data.outputs[0].text));
  expect(mocks.run).toHaveBeenCalledWith(
    expect.objectContaining({
      id: commandDefaults.find((r) => r.command === "/draft")!.id,
      binding: "/draft",
      revision: "rev",
      argument: "keep it brief",
      selection: expect.objectContaining(target),
    }),
  );
  expect(mocks.consume).toHaveBeenCalledTimes(1);
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "Final text" } });
  const [button, fn] =
    mode === "dialog"
      ? (["Schedule", mocks.create] as const)
      : (["Save scheduled text", mocks.save] as const);
  fireEvent.click(screen.getByRole("button", { name: button }));
  await waitFor(() =>
    expect(fn).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "Final text",
        chatId: "individual",
        id: message.id,
      }),
    ),
  );
  expect(mocks.run).toHaveBeenCalledTimes(1);
});
it("runs a bare /draft from the scheduler button without scheduling the command", async () => {
  const field = open("dialog", "/draft");
  fireEvent.click(screen.getByRole("button", { name: "Run automation" }));
  await waitFor(() => expect(field.value).toBe(sent.data.outputs[0].text));
  expect(mocks.run).toHaveBeenCalledTimes(1);
  expect(mocks.create).not.toHaveBeenCalled();
});
it.each([
  "edit",
  "close",
])("keeps newer text and leaves a late reply in drafts on %s", async (how) => {
  let finish!: (value: typeof sent) => void;
  mocks.run.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const field = open("inline");
  fireEvent.change(field, { target: { value: "/draft" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(screen.getByRole("progressbar")).toBeTruthy();
  if (how === "edit")
    fireEvent.change(field, { target: { value: "I wrote my own" } });
  else fireEvent.keyDown(field, { key: "Escape" });
  await act(async () => {
    finish(sent);
  });
  if (how === "edit") expect(field.value).toBe("I wrote my own");
  else expect(screen.queryByRole("textbox")).toBeNull();
  expect(mocks.consume).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
});
it("never schedules an unknown slash command or nests another scheduler", async () => {
  const field = open("dialog");
  for (const text of ["/later test", "/madeup", "/add"]) {
    fireEvent.change(field, { target: { value: text } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
    expect(field.value).toBe(text);
  }
  expect(mocks.run).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.error).toHaveBeenCalledTimes(3);
});

it.each([
  "dialog",
  "inline",
] as const)("confirms additional actions of a renamed input rule in the %s before running the same rule", async (mode) => {
  const base = commandDefaults[2];
  rules = [
    {
      ...base,
      id: "custom",
      command: "!reply",
      actions: [
        ...base.actions,
        { kind: "notes.create", title: "Draft", text: "{text}" },
      ],
    },
  ];
  const field = open(mode);
  fireEvent.change(field, { target: { value: "!reply briefly" } });
  fireEvent.keyDown(field, { key: "Enter" });
  const review = await screen.findByRole("alertdialog");
  expect(review.textContent).toMatch(/Notes/);
  expect(mocks.run).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel automation" }));
  expect(field.value).toBe("!reply briefly");
  expect(mocks.run).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: "Enter" });
  fireEvent.click(
    await screen.findByRole("button", { name: "Run all actions" }),
  );
  await waitFor(() => expect(field.value).toBe(sent.data.outputs[0].text));
  expect(mocks.run).toHaveBeenCalledTimes(1);
  expect(mocks.run).toHaveBeenCalledWith(
    expect.objectContaining({
      id: "custom",
      binding: "!reply",
      argument: "briefly",
    }),
  );
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});

it("doesn't use a previous conversation’s reply even if the new input is identical", async () => {
  let finish!: (value: typeof sent) => void;
  mocks.run.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const props = {
    ...target,
    initialText: "/draft",
    scheduleId: message.id,
    ruleRunId: "pending",
    recipient: "Lee",
    onScheduled: vi.fn(),
    onCancel: vi.fn(),
  };
  const view = render(<MessageLaterDialog {...props} />);
  const field = screen.getByRole("textbox", {
    name: "Message",
  }) as HTMLTextAreaElement;
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(1));
  view.rerender(
    <MessageLaterDialog
      {...props}
      chatId="different"
      conversationId="another"
    />,
  );
  await act(async () => {
    finish(sent);
  });
  expect(field.value).toBe("/draft");
  expect(mocks.consume).not.toHaveBeenCalled();
});

it("never nests a schedule when a rule combines a scheduler and an input action", async () => {
  rules = [
    {
      ...commandDefaults[2],
      actions: [...commandDefaults[2].actions, ...commandDefaults[3].actions],
    },
  ];
  const field = open("dialog", "/draft");
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(mocks.run).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});
