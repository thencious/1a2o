/** @vitest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { commandDefaults, type Workflow } from "@/utils/automation/workspace";
import { contacts } from "@/utils/automation/library/contacts";
import { copySample } from "@/utils/automation/library/sample";
import { WorkflowTest } from "./WorkflowTest";

vi.stubGlobal("React", React);
const test = vi.hoisted(() => vi.fn());
vi.mock("@/utils/actions/local-automation", () => ({
  testLocalAutomationAction: test,
}));
vi.mock("./RuleDestination", () => ({ field: "" }));
afterEach(() => {
  cleanup();
  test.mockReset();
});

it("shows generated output for the tested command only and clears it when the sample changes", async () => {
  const draft = commandDefaults.find((rule) => rule.command === "/draft")!;
  render(
    <WorkflowTest
      rules={commandDefaults}
      domain="messages"
      linkedTimers={[]}
      enabled={false}
      syncPaused
    />,
  );
  fireEvent.change(screen.getByLabelText("Sample text"), {
    target: { value: "/draft briefly" },
  });
  fireEvent.change(screen.getByLabelText("Sample context"), {
    target: { value: "Are we still meeting?" },
  });
  expect(test).not.toHaveBeenCalled();
  test.mockResolvedValue({
    data: {
      ruleIds: [draft.id],
      ruleName: draft.name,
      previews: [
        { ruleId: draft.id, index: 0, sample: 0, output: "See you there!" },
      ],
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "Test with AI" }));
  expect(await screen.findByText("See you there!")).toBeTruthy();
  expect(test).toHaveBeenCalledWith(
    expect.objectContaining({
      trigger: "messages.command",
      item: expect.objectContaining({
        sourceText: "Are we still meeting?",
        text: "/draft briefly",
      }),
    }),
  );
  fireEvent.change(screen.getByLabelText("Sample context"), {
    target: { value: "Will you send it?" },
  });
  expect(screen.queryByText("See you there!")).toBeNull();
});

it("displays a decision per source line even when both lines invoke the same rule", async () => {
  const rule: Workflow = {
    id: "r",
    trigger: "notes.checklist",
    name: "Pick tasks",
    enabled: true,
    filters: [],
    matchPolicy: "all",
    prompt: "Filter requests",
    promptSteps: ["match"],
    actions: [{ kind: "tasks.create", title: "{text}" }],
  };
  render(
    <WorkflowTest
      rules={[rule]}
      domain="notes"
      linkedTimers={[]}
      enabled
      syncPaused={false}
    />,
  );
  fireEvent.change(screen.getByLabelText("Sample text"), {
    target: { value: "- [ ] First\n- [ ] Second" },
  });
  test.mockResolvedValue({
    data: {
      ruleIds: ["r"],
      ruleName: rule.name,
      previews: [{ ruleId: "r", sample: 1, index: 0, title: "Second" }],
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "Test with AI" }));
  expect(await screen.findByText("Skipped")).toBeTruthy();
  expect(screen.getAllByText("Matched")).toHaveLength(1);
});

it("keeps result templates safe before the previous live action runs", () => {
  const rule: Workflow = {
    id: "r",
    trigger: "notes.created",
    name: "Summaries",
    enabled: true,
    filters: [],
    actions: [
      { kind: "notes.create", title: "Record" },
      { kind: "tasks.create", title: "{result.id}" },
    ],
  };
  render(
    <WorkflowTest
      rules={[rule]}
      domain="notes"
      linkedTimers={[]}
      enabled
      syncPaused={false}
    />,
  );
  expect(screen.getByText("Summaries")).toBeTruthy();
  expect(test).not.toHaveBeenCalled();
});

it("tests a plain action chain on request with the displayed revision and no unrelated mail context", async () => {
  const rule: Workflow = {
    id: "r",
    trigger: "notes.created",
    name: "Prepare a task",
    enabled: true,
    filters: [],
    actions: [
      { kind: "general.show", text: "Review {title}" },
      { kind: "tasks.create", title: "{result.text}" },
    ],
  };
  render(
    <WorkflowTest
      rules={[rule]}
      linkedTimers={[]}
      enabled
      domain="notes"
      syncPaused={false}
      revision="book-1"
    />,
  );
  fireEvent.change(screen.getByLabelText("Sample title"), {
    target: { value: "Plans" },
  });
  const testButton = screen.getByRole("button", { name: "Test automations" });
  expect(test).not.toHaveBeenCalled();
  test.mockResolvedValue({
    data: {
      ruleName: rule.name,
      previews: [
        { ruleId: rule.id, index: 0, sample: 0, output: "Review Plans" },
        { ruleId: rule.id, index: 1, sample: 0, title: "Review Plans" },
      ],
    },
  });
  fireEvent.click(testButton);
  expect(await screen.findByText("Review Plans")).toBeTruthy();
  expect(test).toHaveBeenCalledWith(
    expect.objectContaining({
      revision: "book-1",
      item: expect.objectContaining({
        title: "Plans",
        direction: undefined,
        thread: undefined,
        labels: undefined,
        mailStage: undefined,
      }),
    }),
  );
});

it("exposes a mail timer's ordinary label and email event filters in the test panel", () => {
  const rule: Workflow = {
    id: "r",
    trigger: "mail.timer",
    timerId: "follow-up",
    name: "Review status",
    enabled: true,
    filters: [
      { field: "direction", operator: "equals", value: "Outgoing" },
      { field: "labels", operator: "equals", value: "To Reply" },
    ],
    actions: [{ kind: "general.show", text: "{title}" }],
  };
  render(
    <WorkflowTest
      rules={[rule]}
      linkedTimers={[
        { id: "follow-up", name: "Follow up", anchor: "now", offset: 30 },
      ]}
      enabled
      domain="mail"
      syncPaused={false}
    />,
  );
  fireEvent.change(screen.getByLabelText("Sample timer"), {
    target: { value: "follow-up" },
  });
  expect(screen.queryByText("Review status")).toBeNull();
  fireEvent.change(screen.getByDisplayValue("New email"), {
    target: { value: "Outgoing" },
  });
  expect(screen.queryByText("Review status")).toBeNull();
  expect(screen.queryByRole("option", { name: "To Reply" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Sample labels"), {
    target: { value: "FYI\nTo Reply" },
  });
  expect(screen.getByText("Review status")).toBeTruthy();
});

it("previews contact details with explicit values without guessing from free text", () => {
  const rule = copySample(
    contacts.find((item) =>
      item.filters?.some((f) => f.field === "contactDomains"),
    )!,
  );
  render(
    <WorkflowTest
      rules={[rule]}
      domain="contacts"
      linkedTimers={[]}
      enabled
      syncPaused={false}
    />,
  );
  const domains = screen.getByLabelText("Distinct email domains");
  expect(screen.queryByLabelText("Phone numbers")).toBeNull();
  expect(screen.getByText("No matching automations")).toBeTruthy();
  fireEvent.change(domains, { target: { value: "One" } });
  expect(screen.queryByText(rule.name)).toBeNull();
  fireEvent.change(domains, { target: { value: "Multiple" } });
  expect(screen.getByText(rule.name)).toBeTruthy();
  fireEvent.change(domains, { target: { value: "" } });
  expect(screen.queryByText(rule.name)).toBeNull();
  expect(test).not.toHaveBeenCalled();
});
