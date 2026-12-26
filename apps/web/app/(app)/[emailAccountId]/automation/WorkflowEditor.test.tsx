/** @vitest-environment jsdom */
import { stubResizeObserver } from "@/__tests__/resize-observer";
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { defaultRules, type RuleDomain } from "@/utils/automation/local-rules";
import { synchronizedRule } from "@/utils/automation/upgrade";
import { switchTrigger, workflowValue } from "@/utils/automation/rule-editor";
import {
  commandDefaults,
  workflowSchema,
  type Workflow,
  matchesEvent,
} from "@/utils/automation/workspace";
import { WorkflowEditor } from "./WorkflowEditor";

vi.stubGlobal("React", React);
stubResizeObserver();
vi.mock("../assistant/RuleDialog", () => ({ RuleDialog: () => null }));
vi.mock("./RuleLabel", () => ({ RuleLabel: () => null }));
// Exercise the real list, including the label choice. Isolate only remote
// destination fields and the action menu used to choose a second action.
vi.mock("./ActionFields", () => ({
  ActionFields: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./ActionPicker", () => ({
  ActionPicker: ({
    onChange,
    value,
  }: React.ComponentProps<typeof import("./ActionPicker").ActionPicker>) =>
    value.endsWith(".label") ? null : (
      <button
        type="button"
        onClick={() =>
          onChange({ kind: "notes.create", title: "Summary", text: "{text}" })
        }
      >
        Add note
      </button>
    ),
}));

afterEach(cleanup);

it.each([
  ["mail", "emails", "lines"],
  ["messages", "lines", "messages"],
] as const)("edits the %s thread range using All or Most recent and a count", (domain, unit, legacy) => {
  const save = vi.fn();
  const initial = workflowSchema.parse({
    ...commandDefaults[2],
    trigger: `${domain}.command`,
    scope: legacy,
    historyLimit: 12,
  });
  render(
    <WorkflowEditor
      initial={initial}
      editing
      busy={false}
      error=""
      save={save}
      close={vi.fn()}
      rules={[]}
    />,
  );
  const choose = (label: string, value: string) =>
    fireEvent.change(screen.getByRole("combobox", { name: label }), {
      target: { value },
    });
  const count = () =>
    screen.getByRole<HTMLInputElement>("spinbutton", { name: "Context count" });
  expect(screen.queryByRole("combobox", { name: "History unit" })).toBeNull();
  expect(count().value).toBe("12");
  expect(screen.getByText(unit)).toBeTruthy();
  choose("Thread range", "all");
  expect(
    screen.queryByRole("spinbutton", { name: "Context count" }),
  ).toBeNull();
  expect(screen.queryByText(unit)).toBeNull();
  choose(
    "Thread range",
    screen.getByRole<HTMLOptionElement>("option", { name: "Most recent" })
      .value,
  );
  expect(count().value).toBe("12");
  fireEvent.change(count(), { target: { value: "1" } });
  expect(screen.getByText(unit.slice(0, -1))).toBeTruthy();
  choose("Context scope", "item");
  expect(screen.queryByRole("combobox", { name: "Thread range" })).toBeNull();
  choose("Context scope", "thread");
  fireEvent.change(count(), { target: { value: "250" } });
  expect(count().checkValidity()).toBe(true);
  fireEvent.blur(count());
  expect(count().value).toBe("250");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(
    workflowSchema.parse(workflowValue(save.mock.calls[0][0])),
  ).toMatchObject({
    scope: "thread",
    historyLimit: 250,
  });
});

it.each([
  ["first", "General", true],
  ["all", "All", false],
] as const)("explains the inferred %s label choice in its action until the prompt changes", (matchPolicy, name, checked) => {
  const save = vi.fn();
  const initial: Workflow = {
    ...synchronizedRule("messages", defaultRules("messages")[0]),
    matchPolicy,
  };
  render(
    <WorkflowEditor
      initial={initial}
      editing
      busy={false}
      error=""
      save={save}
      close={vi.fn()}
      rules={[]}
    />,
  );
  expect(screen.queryByRole("combobox", { name: "Matching order" })).toBeNull();
  const step = within(screen.getByRole("group", { name: "Action 1" }));
  expect(
    step.getByRole("button", { name: "Explain Exclusive within group" }),
  ).toBeTruthy();
  const group = step.getByRole<HTMLInputElement>("combobox", {
    name: "Label group",
  });
  const exclusive = step.getByRole<HTMLInputElement>("checkbox", {
    name: "Exclusive within group",
  });
  expect(group.value).toBe(name);
  expect(exclusive.checked).toBe(checked);
  fireEvent.change(screen.getByRole("textbox", { name: "Prompt" }), {
    target: { value: "Include invoices and also run other matches." },
  });
  expect(group.value).toBe("All");
  expect(exclusive.checked).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const saved = workflowSchema.parse(workflowValue(save.mock.calls[0][0]));
  expect(saved.enabled).toBe(false);
  expect(saved.promptReview?.state).toBe("pending");
  expect(saved.matchPolicy).toBeUndefined();
});

it.each<RuleDomain>([
  "messages",
  "calendars",
])("edits the trigger on a saved %s classifier, including subsequent action edits", (domain) => {
  const save = vi.fn();
  const original = synchronizedRule(domain, defaultRules("messages")[0]);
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
  expect((menu as HTMLButtonElement).value).toBe(original.trigger);
  fireEvent.click(menu);
  fireEvent.click(screen.getByRole("option", { name: "Typed text" }));
  const binding = screen.getByLabelText("Text trigger");
  expect(
    screen.queryByLabelText("Allow additional text after a space"),
  ).toBeNull();
  toggleTriggerOptions();
  expect(
    screen.getByLabelText("Allow additional text after a space"),
  ).toBeTruthy();
  toggleTriggerOptions();
  expect(screen.getByLabelText("Text trigger")).toBe(binding);
  const submit = screen.getByRole("button", {
    name: "Save",
  }) as HTMLButtonElement;
  if (domain === "messages") {
    fireEvent.change(binding, { target: { value: "/draft" } });
    expect(submit.disabled).toBe(true);
  }
  fireEvent.change(binding, { target: { value: "/work" } });
  fireEvent.click(screen.getByRole("button", { name: "Add Action" }));
  fireEvent.click(screen.getByRole("button", { name: "Add note" }));
  fireEvent.click(submit);
  expect(save).toHaveBeenCalledTimes(1);
  expect(
    workflowSchema.parse(workflowValue(save.mock.calls[0][0])),
  ).toMatchObject({
    id: original.id,
    name: original.name,
    enabled: false,
    promptReview: { state: "pending", enable: true },
    prompt: original.prompt,
    trigger: `${domain}.command`,
    command: "/work",
    actions: [
      { kind: `${domain}.label`, label: "Business" },
      { kind: "notes.create" },
    ],
  });
});

const scoped: Workflow = {
  id: "mail-rule",
  name: "Label follow up",
  trigger: "mail.inbox",
  mailboxId: "work",
  enabled: true,
  filters: [
    { field: "direction", operator: "equals", value: "Incoming" },
    { field: "labels", operator: "equals", value: "To Reply" },
  ],
  actions: [{ kind: "mail.label", label: "Project" }],
};
function mailEditor(initial: Workflow) {
  const save = vi.fn();
  render(
    <WorkflowEditor
      initial={initial}
      editing
      mailboxId="work"
      busy={false}
      error=""
      close={vi.fn()}
      save={save}
      rules={[]}
    />,
  );
  return () => {
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    return workflowSchema.parse(workflowValue(save.mock.calls[0][0]));
  };
}
function toggleTriggerOptions() {
  fireEvent.click(
    screen.getByRole("button", { name: "More options for trigger" }),
  );
}
function selectLabel(n: number, value: string) {
  const condition = within(
    screen.getByRole("group", { name: `Condition ${n}` }),
  );
  fireEvent.change(condition.getByLabelText("Filter field"), {
    target: { value: "labels" },
  });
  expect(
    (condition.getByLabelText("Comparison") as HTMLSelectElement).value,
  ).toBe("equals");
  fireEvent.change(condition.getByLabelText("Filter value"), {
    target: { value },
  });
}
it("keeps the event visible and hides optional comparisons and joins until requested", () => {
  const save = mailEditor({ ...scoped, filters: scoped.filters.slice(0, 1) });
  expect(screen.getByRole("combobox", { name: "Trigger" })).toBeTruthy();
  const toggle = screen.getByRole("button", {
    name: "More options for trigger",
  });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByLabelText("Filter field")).toBeNull();
  expect(screen.queryByRole("button", { name: "OR" })).toBeNull();
  toggleTriggerOptions();
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("button", { name: "AND" })).toBeTruthy();
  selectLabel(1, "Follow up");
  toggleTriggerOptions();
  expect(screen.getByText(/Label .*Follow up/)).toBeTruthy();
  expect(screen.queryByLabelText("Filter value")).toBeNull();
  expect(save().filters).toEqual([
    scoped.filters[0],
    { field: "labels", operator: "equals", value: "Follow up" },
  ]);
});
it("shows cooldown with trigger options and preserves both the interval and filters when folded", () => {
  const save = mailEditor({ ...scoped, cooldownMs: 86_400_000 });
  const toggle = screen.getByRole("button", {
    name: "More options for trigger",
  });
  const picker = screen.getByRole("combobox", { name: "Trigger" });
  expect(toggle.textContent).toContain("1d cooldown");
  expect(screen.queryByLabelText("Days")).toBeNull();
  toggleTriggerOptions();
  expect(screen.getByRole("combobox", { name: "Trigger" })).toBe(picker);
  expect(screen.getByLabelText("Days").getAttribute("aria-valuenow")).toBe("1");
  fireEvent.change(screen.getByLabelText("Minutes"), {
    target: { value: "05" },
  });
  toggleTriggerOptions();
  expect(toggle.textContent).toContain("1d 5m cooldown");
  expect(screen.queryByLabelText("Minutes")).toBeNull();
  expect(save()).toMatchObject({
    filters: scoped.filters,
    cooldownMs: 86_700_000,
  });
});

it("keeps fields and More options inside their own persistent panels with one cooldown before the condition controls", () => {
  mailEditor({
    ...scoped,
    orTriggers: [
      {
        trigger: "mail.inbox",
        filters: [
          { field: "direction", operator: "equals", value: "Outgoing" },
        ],
      },
    ],
  });
  const trigger = screen.getByRole("group", { name: "Trigger settings" });
  const prompt = screen.getByRole("group", { name: "Prompt settings" });
  expect(
    within(trigger).getByRole("combobox", { name: "Trigger" }),
  ).toBeTruthy();
  expect(within(prompt).getByRole("textbox", { name: "Prompt" })).toBeTruthy();
  const options = within(trigger).getByRole("button", {
    name: "More options for trigger",
  });
  fireEvent.click(options);
  fireEvent.click(
    within(prompt).getByRole("button", { name: "More options for prompt" }),
  );
  const cooldown = within(trigger).getByRole("group", { name: "Cooldown" });
  expect(
    within(prompt).getByLabelText("Skip unchanged source text"),
  ).toBeTruthy();
  for (const button of within(trigger).getAllByRole("button", {
    name: /^(AND|AND NOT|OR)$/,
  })) {
    expect(
      cooldown.compareDocumentPosition(button) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
  fireEvent.click(options);
  expect(screen.getByRole("group", { name: "Trigger settings" })).toBe(trigger);
  expect(screen.getByRole("group", { name: "Prompt settings" })).toBe(prompt);
  expect(screen.queryByRole("group", { name: "Cooldown" })).toBeNull();
});

it("keeps prompt options independent and allows clearing a cooldown without another disclosure", () => {
  const save = mailEditor({
    ...scoped,
    prompt: "Match purchases.",
    promptSteps: ["match"],
  });
  const prompt = screen.getByRole("button", {
    name: "More options for prompt",
  });
  fireEvent.click(prompt);
  expect(screen.queryByLabelText("Days")).toBeNull();
  toggleTriggerOptions();
  expect(prompt.getAttribute("aria-expanded")).toBe("true");
  expect(screen.queryByRole("button", { name: "Remove cooldown" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Milliseconds"), {
    target: { value: "100" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Remove cooldown" }));
  expect(
    screen.getByLabelText("Milliseconds").getAttribute("aria-valuenow"),
  ).toBe("0");
  toggleTriggerOptions();
  expect(screen.queryByText(/100ms cooldown/)).toBeNull();
  expect(save().cooldownMs).toBeUndefined();
});

it("summarizes a saved exclusion and alternative without changing them on save", () => {
  const initial: Workflow = {
    ...scoped,
    filters: [
      ...scoped.filters,
      { field: "sender", operator: "equals", value: "Alex", join: "andNot" },
    ],
    orTriggers: [
      {
        trigger: "mail.inbox",
        filters: [
          { field: "direction", operator: "equals", value: "Outgoing" },
          { field: "text", operator: "starts", value: "Please" },
        ],
      },
    ],
  };
  const save = mailEditor(initial);
  expect(screen.getByText(/To Reply.*AND NOT.*Alex.*OR.*Please/)).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "More options for trigger" })
      .textContent,
  ).toContain("2 alternatives");
  expect(screen.queryByLabelText("Filter field")).toBeNull();
  expect(
    screen.queryByRole("combobox", { name: "Alternative trigger" }),
  ).toBeNull();
  toggleTriggerOptions();
  expect(screen.getAllByLabelText("Filter field")).toHaveLength(3);
  toggleTriggerOptions();
  expect(save()).toMatchObject(initial);
});
it("stores late delivery on each timer action and clears it when replacing the action or trigger", () => {
  const save = vi.fn();
  const initial: Workflow = {
    id: "listener",
    name: "Follow up",
    trigger: "tasks.timer",
    timerId: "alarm",
    enabled: true,
    filters: [],
    actions: [
      { kind: "tasks.urgent", runLate: true },
      { kind: "tasks.remind" },
    ],
  };
  const setter: Workflow = {
    id: "producer",
    name: "Watch",
    enabled: true,
    trigger: "tasks.scheduled",
    filters: [],
    actions: [
      {
        kind: "general.timer",
        timer: { id: "alarm", name: "Deadline", anchor: "start", offset: 0 },
      },
    ],
  };
  render(
    <WorkflowEditor
      initial={initial}
      editing
      busy={false}
      error=""
      save={save}
      close={vi.fn()}
      rules={[setter, initial]}
    />,
  );
  const boxes = () =>
    screen.getAllByRole<HTMLInputElement>("checkbox", {
      name: "Run if over 24 hours late",
    });
  expect(boxes().map((x) => x.checked)).toEqual([true, false]);
  fireEvent.click(boxes()[1]);
  fireEvent.click(screen.getAllByRole("button", { name: "Add note" })[0]);
  expect(boxes().map((x) => x.checked)).toEqual([false, true]);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const saved = workflowSchema.parse(workflowValue(save.mock.calls[0][0]));
  expect(saved.actions.map((a) => a.runLate)).toEqual([undefined, true]);
  const ordinary = switchTrigger(saved, "tasks.created");
  expect(ordinary.actions.some((a) => a.runLate)).toBe(false);
  expect(
    workflowSchema.safeParse({ ...ordinary, actions: saved.actions }).success,
  ).toBe(false);
});
it("keeps timer setup visible and lets the two sets of conditions open independently", () => {
  render(
    <WorkflowEditor
      initial={{
        id: "reminder",
        name: "Remind me",
        trigger: "tasks.timer",
        enabled: true,
        filters: [],
        actions: [{ kind: "notes.create", title: "Follow up" }],
      }}
      editing
      busy={false}
      error=""
      save={vi.fn()}
      close={vi.fn()}
      rules={[]}
    />,
  );
  fireEvent.change(screen.getByLabelText("Timer"), {
    target: { value: "new" },
  });
  const timer = screen.getByRole("button", {
    name: "More options for timer trigger",
  });
  expect(timer.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByLabelText("Include deadlines already past")).toBeNull();
  expect(screen.getByLabelText("Timer offset")).toBeTruthy();
  toggleTriggerOptions();
  expect(timer.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(timer);
  expect(screen.getAllByLabelText("Filter field")).toHaveLength(2);
  const [setupField] = screen.getAllByLabelText("Filter field");
  fireEvent.change(setupField, { target: { value: "title" } });
  toggleTriggerOptions();
  expect(screen.getAllByLabelText("Filter field")).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("Filter value"), {
    target: { value: "Follow up" },
  });
  toggleTriggerOptions();
  fireEvent.click(screen.getByLabelText("Include deadlines already past"));
  fireEvent.click(timer);
  expect(screen.getByText(/Including past deadlines.*Follow up/)).toBeTruthy();
  expect(screen.getAllByLabelText("Filter field")).toHaveLength(1);
  toggleTriggerOptions();
  expect(screen.queryByLabelText("Filter field")).toBeNull();
  fireEvent.click(timer);
  expect(
    (
      screen.getByLabelText(
        "Include deadlines already past",
      ) as HTMLInputElement
    ).checked,
  ).toBe(true);
});

it.each([
  "",
  "   ",
])("does not hide an incomplete required condition (%j)", (value) => {
  mailEditor(scoped);
  toggleTriggerOptions();
  fireEvent.change(screen.getByLabelText("Filter value"), {
    target: { value },
  });
  toggleTriggerOptions();
  expect(screen.getByLabelText("Filter value")).toBe(document.activeElement);
});

it("uses the normal Label comparison on both mail events with no second category", () => {
  const save = mailEditor(scoped);
  expect(screen.queryByRole("radiogroup")).toBeNull();
  toggleTriggerOptions();
  expect(screen.getByDisplayValue("Label")).toBeTruthy();
  expect(screen.getByDisplayValue("To Reply")).toBeTruthy();
  fireEvent.click(screen.getByRole("combobox", { name: "Trigger" }));
  expect(screen.queryByRole("option", { name: /status/i })).toBeNull();
  expect(screen.getByRole("option", { name: "New email" })).toBeTruthy();
  fireEvent.click(screen.getByRole("option", { name: "Sent email" }));
  const updated = save();
  expect(updated.filters).toEqual([
    { field: "direction", operator: "equals", value: "Outgoing" },
    scoped.filters[1],
  ]);
  expect(updated.actions).toEqual([{ kind: "mail.label", label: "Project" }]);
  expect(updated.mailboxId).toBe("work");
});
it("removes the label comparison without changing the sender or the other OR group", () => {
  const save = mailEditor({
    ...scoped,
    filters: [
      ...scoped.filters,
      { field: "sender", operator: "equals", value: "Alex" },
    ],
    orTriggers: [
      {
        trigger: "mail.inbox",
        filters: [
          { field: "direction", operator: "equals", value: "Outgoing" },
          { field: "text", operator: "starts", value: "Please" },
        ],
      },
    ],
  });
  toggleTriggerOptions();
  fireEvent.click(screen.getByRole("button", { name: "Remove condition 1" }));
  const rule = save();
  const item = {
    id: "mail",
    title: "",
    text: "",
    sender: "Alex",
    direction: "Incoming",
    mailboxId: "work",
  };
  expect(matchesEvent(rule, "mail.inbox", item)).toBe(true);
  expect(matchesEvent(rule, "mail.inbox", { ...item, sender: "Robot" })).toBe(
    false,
  );
  expect(
    matchesEvent(rule, "mail.inbox", {
      ...item,
      sender: "Robot",
      direction: "Outgoing",
      text: "Please check",
    }),
  ).toBe(true);
});

it("offers the complete mail event and comparison on every row and matches both on the same email", () => {
  const initial: Workflow = {
    id: "complete",
    name: "Quote follow-up",
    enabled: true,
    trigger: "mail.inbox",
    mailboxId: "work",
    filters: [{ field: "direction", operator: "equals", value: "Incoming" }],
    actions: [{ kind: "tasks.create", title: "Review" }],
  };
  const save = vi.fn();
  const editor = (rule: Workflow) => (
    <WorkflowEditor
      initial={rule}
      editing
      mailboxId="work"
      busy={false}
      error=""
      close={vi.fn()}
      save={save}
      rules={[]}
    />
  );
  const view = render(editor(initial));
  toggleTriggerOptions();
  const first = within(screen.getByRole("group", { name: "Condition 1" }));
  const field = first.getByLabelText("Filter field");
  expect(within(field).getByRole("option", { name: "Subject" })).toBeTruthy();
  fireEvent.change(field, { target: { value: "title" } });
  fireEvent.change(first.getByLabelText("Filter value"), {
    target: { value: "quote" },
  });
  fireEvent.click(screen.getByRole("button", { name: "AND" }));
  selectLabel(2, "To Reply");
  fireEvent.click(screen.getByRole("button", { name: "AND" }));
  const third = within(screen.getByRole("group", { name: "Condition 3" }));
  expect((first.getByLabelText("Filter value") as HTMLInputElement).value).toBe(
    "quote",
  );
  fireEvent.change(third.getByLabelText("Filter field"), {
    target: { value: "sender" },
  });
  fireEvent.change(third.getByLabelText("Comparison"), {
    target: { value: "equals" },
  });
  fireEvent.change(third.getByLabelText("Filter value"), {
    target: { value: "Sam" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const rule = workflowSchema.parse(workflowValue(save.mock.calls[0][0]));
  const item = {
    id: "mail",
    title: "Quote",
    text: "",
    sender: "Sam",
    labels: ["Project", "To Reply"],
    direction: "Incoming",
    mailboxId: "work",
  };
  expect(matchesEvent(rule, "mail.inbox", item)).toBe(true);
  for (const alt of [
    { sender: "Ann" },
    { sender: "Samantha" },
    { title: "Hello" },
    { direction: "Outgoing" },
    { labels: ["FYI"] },
    { mailboxId: "other" },
  ]) {
    expect(matchesEvent(rule, "mail.inbox", { ...item, ...alt })).toBe(false);
  }
  expect(matchesEvent(rule, "mail.received", item)).toBe(false);
  view.unmount();
  render(editor(rule));
  toggleTriggerOptions();
  expect(
    screen.getByRole("group", { name: "Condition 1" }).textContent,
  ).toContain("New email");
  const reopened = within(screen.getByRole("group", { name: "Condition 2" }));
  expect(
    (reopened.getByLabelText("Filter value") as HTMLInputElement).value,
  ).toBe("To Reply");
  expect(screen.getByDisplayValue("Sam")).toBeTruthy();
});

it("keeps the main event editable after adding comparisons on the same note", () => {
  const original: Workflow = {
    id: "edit-note",
    name: "Review orders",
    enabled: true,
    trigger: "notes.created",
    filters: [
      { field: "title", operator: "contains", value: "orders" },
      { field: "text", operator: "contains", value: "paid", join: "andNot" },
    ],
    actions: [{ kind: "tasks.create", title: "Review" }],
  };
  const save = vi.fn();
  render(
    <WorkflowEditor
      initial={original}
      editing
      busy={false}
      error=""
      close={vi.fn()}
      save={save}
      rules={[]}
    />,
  );
  const primary = within(screen.getByRole("group", { name: "Condition 1" }));
  fireEvent.click(primary.getByRole("combobox", { name: "Trigger" }));
  fireEvent.click(screen.getByRole("option", { name: "Note edited" }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const saved = workflowSchema.parse(workflowValue(save.mock.calls[0][0]));
  expect(saved.trigger).toEqual("notes.changed");
  expect(saved.filters).toEqual(original.filters);
});

it("edits a partial label match and excludes another label on the same email", () => {
  const original: Workflow = {
    id: "advanced",
    name: "Follow ups",
    enabled: true,
    trigger: "mail.received",
    filters: [{ field: "labels", operator: "contains", value: "Reply" }],
    actions: [{ kind: "tasks.create", title: "Review" }],
  };
  const save = vi.fn();
  render(
    <WorkflowEditor
      initial={original}
      editing
      busy={false}
      error=""
      close={vi.fn()}
      save={save}
      rules={[]}
    />,
  );
  toggleTriggerOptions();
  const first = within(screen.getByRole("group", { name: "Condition 1" }));
  expect(first.queryByRole("radiogroup")).toBeNull();
  expect((first.getByLabelText("Filter value") as HTMLInputElement).value).toBe(
    "Reply",
  );
  fireEvent.click(screen.getByRole("button", { name: "AND NOT" }));
  selectLabel(2, "Awaiting Reply");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const rule = workflowSchema.parse(workflowValue(save.mock.calls[0][0]));
  const message = { id: "m", title: "", text: "" };
  for (const status of ["To Reply", "Awaiting Reply", "FYI"]) {
    expect(
      matchesEvent(rule, "mail.received", {
        ...message,
        labels: [status],
      }),
    ).toBe(status === "To Reply");
  }
});

it("keeps an unchecked group editable and preserves it when the label is reopened", async () => {
  const save = mailEditor({ ...scoped, exclusiveGroup: "Conversation status" });
  const field = screen.getByRole<HTMLInputElement>("combobox", {
    name: "Label group",
  });
  const box = screen.getByRole<HTMLInputElement>("checkbox", {
    name: "Exclusive within group",
  });
  expect(field.value).toBe("Conversation status");
  expect(box.checked).toBe(true);
  fireEvent.click(box);
  expect(field.value).toBe("Conversation status");
  expect(box.checked).toBe(false);
  const saved = save();
  expect(saved.actions[0]).toMatchObject({
    labelGroup: "Conversation status",
    exclusiveGroup: null,
  });
  cleanup();
  const again = mailEditor(saved);
  const reopened = screen.getByRole<HTMLInputElement>("combobox", {
    name: "Label group",
  });
  const check = screen.getByRole<HTMLInputElement>("checkbox", {
    name: "Exclusive within group",
  });
  expect(reopened.value).toBe("Conversation status");
  expect(check.checked).toBe(false);
  fireEvent.focus(reopened);
  const list = within(await screen.findByRole("listbox"));
  expect(list.getAllByRole("option").map((o) => o.textContent)).toEqual([
    "All",
    "Conversation status",
  ]);
  fireEvent.click(list.getByRole("option", { name: "All" }));
  fireEvent.click(check);
  expect(again().actions[0].exclusiveGroup).toBe("All");
});

it("creates a named group with Enter without saving the form and retains its setting through a prompt edit", async () => {
  const save = mailEditor(scoped);
  const group = screen.getByRole<HTMLInputElement>("combobox", {
    name: "Label group",
  });
  expect(group.value).toBe("All");
  fireEvent.focus(group);
  const list = within(await screen.findByRole("listbox"));
  expect(list.getAllByRole("option").map((o) => o.textContent)).toEqual([
    "All",
  ]);
  fireEvent.change(group, { target: { value: "Delivery   speed" } });
  const option = await screen.findByRole("option", {
    name: /Create.*Delivery speed/,
  });
  expect(option).toBeTruthy();
  expect(fireEvent.keyDown(group, { key: "Enter" })).toBe(false);
  expect(group.value).toBe("Delivery speed");
  expect(screen.queryByRole("listbox")).toBeNull();
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Exclusive within group" }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Prompt" }), {
    target: { value: "Match urgent requests." },
  });
  expect(group.value).toBe("Delivery speed");
  expect(save().actions[0].exclusiveGroup).toBe("Delivery speed");
});
