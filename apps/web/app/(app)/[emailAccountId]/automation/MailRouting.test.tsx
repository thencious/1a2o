/** @vitest-environment jsdom */
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserver } from "@/__tests__/resize-observer";
import {
  matchesEvent,
  workflowSchema,
  type Workflow,
} from "@/utils/automation/workspace";
import {
  editorMailbox,
  updateEditorRule,
  workflowValue,
} from "@/utils/automation/rule-editor";
import { WorkflowEditor } from "./WorkflowEditor";

vi.stubGlobal("React", React);
stubResizeObserver();
vi.mock("../assistant/RuleDialog", () => ({ RuleDialog: () => null }));
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    data: {
      emailAccounts: [
        {
          id: "work",
          email: "work@example.org",
          account: { provider: "google" },
        },
        {
          id: "home",
          email: "home@example.org",
          account: { provider: "microsoft" },
        },
      ],
    },
  }),
}));
vi.mock("@/providers/EmailAccountProvider", () => ({
  useAccount: () => ({ emailAccountId: "work" }),
}));
vi.mock("@/hooks/useFeatureFlags", () => ({
  useIntegrationActionsEnabled: () => true,
}));
afterEach(cleanup);

const mail: Workflow = {
  id: "star-important",
  name: "Star invoices",
  enabled: true,
  trigger: "mail.inbox",
  mailboxId: "work",
  filters: [
    { field: "direction", operator: "equals", value: "Incoming" },
    { field: "title", operator: "contains", value: "invoice" },
  ],
  actions: [{ kind: "mail.star" }, { kind: "mail.read" }],
};
function openRule(rule: Workflow) {
  const save = vi.fn();
  render(
    <WorkflowEditor
      initial={rule}
      editing
      busy={false}
      error=""
      close={vi.fn()}
      mailboxId="work"
      rules={[]}
      save={save}
    />,
  );
  return () => {
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledTimes(1);
    return workflowSchema.parse(workflowValue(save.mock.calls[0][0]));
  };
}
function pickScope(name: string) {
  fireEvent.click(screen.getByRole("combobox", { name: "Inbox scope" }));
  fireEvent.click(screen.getByRole("option", { name }));
}
it("sets an actual account once in Trigger for every Mail action and keeps the subject filter", () => {
  const save = openRule(mail);
  expect(screen.queryAllByLabelText("Mailbox")).toHaveLength(0);
  expect(
    screen.getByRole("combobox", { name: "Inbox scope" }).textContent,
  ).toContain("work@example.org");
  pickScope("home@example.org");
  const saved = save();
  expect(saved.actions).toEqual(mail.actions);
  expect(saved.filters).toEqual(mail.filters);
  const item = {
    id: "id",
    mailboxId: "home",
    direction: "Incoming",
    title: "An invoice",
    text: "",
  };
  expect(matchesEvent(saved, "mail.inbox", item)).toBe(true);
  expect(
    matchesEvent(saved, "mail.inbox", { ...item, mailboxId: "work" }),
  ).toBe(false);
  expect(matchesEvent(saved, "mail.inbox", { ...item, title: "Other" })).toBe(
    false,
  );
});
it("lets All inboxes follow each triggering account without picking From or a fixed message", () => {
  const save = openRule({
    ...mail,
    actions: [
      {
        kind: "mail.draft",
        recipient: "a@example.org",
        title: "Review",
        text: "{text}",
      },
      { kind: "mail.draftReply", threadDraft: true },
    ],
  });
  pickScope("All inboxes");
  for (const label of ["Mailbox", "From", "Search for an email"])
    expect(screen.queryByLabelText(label)).toBeNull();
  const saved = save();
  expect(saved.trigger).toBe("mail.received");
  expect(saved.mailboxId).toBeUndefined();
  expect(saved.actions.every((a) => !a.target && !a.messageId)).toBe(true);
  for (const mailboxId of ["home", "work"])
    expect(
      matchesEvent(saved, "mail.received", {
        id: "id",
        title: "invoice",
        text: "",
        mailboxId,
      }),
    ).toBe(true);
});
it("keeps the explicit destination on a mail action initiated in another tab", () => {
  const save = openRule({
    ...mail,
    trigger: "notes.created",
    mailboxId: undefined,
    filters: [],
    actions: [
      {
        kind: "mail.draft",
        recipient: "a@example.org",
        title: "Review",
        text: "{text}",
      },
    ],
  });
  fireEvent.change(screen.getByLabelText("From"), {
    target: { value: "home" },
  });
  expect(save().actions[0].target).toBe("home");
});
it("never silently redirects a saved explicit action when the trigger moves", () => {
  const save = openRule({
    ...mail,
    actions: [
      {
        kind: "mail.draft",
        target: "home",
        recipient: "a@example.org",
        title: "Review",
        text: "{text}",
      },
    ],
  });
  pickScope("All inboxes");
  const saved = save();
  expect(saved.actions[0].target).toBe("home");
});

it("drops stale folder IDs, channels and approvals but keeps labels and deliberate fixed destinations", () => {
  const rule: Workflow = {
    ...mail,
    actions: [
      { kind: "mail.label", label: "Invoices" },
      { kind: "mail.move", folder: "work-folder" },
      { kind: "mail.chatNotify", channel: "work-chat", approved: true },
      { kind: "mail.star", target: "work", messageId: "keep-this" },
      {
        kind: "mail.send",
        approved: true,
        title: "Review",
        text: "Review",
        recipient: "a@example.org",
      },
    ],
  };
  const same = updateEditorRule(rule, { mailboxId: "work" });
  expect(same.actions[1].folder).toBe("work-folder");
  const changed = updateEditorRule(rule, { mailboxId: "home" });
  expect(changed.actions[0].label).toBe("Invoices");
  expect(changed.actions[1].folder).toBeUndefined();
  expect(changed.actions[2].channel).toBeUndefined();
  expect(changed.actions[3]).toEqual(rule.actions[3]);
  expect(changed.actions[4].approved).toBeFalsy();
  expect(rule.actions[1].folder).toBe("work-folder");
});
it("binds timer action options to the account which sets the timer, including an unsaved setup", () => {
  const setup: Workflow = {
    ...mail,
    mailboxId: "home",
    actions: [
      {
        kind: "general.timer",
        timer: { id: "alarm", name: "check", anchor: "now", offset: 30 },
      },
    ],
  };
  const listener: Workflow = {
    ...mail,
    trigger: "mail.timer",
    mailboxId: undefined,
    timerId: "alarm",
    filters: [],
  };
  expect(editorMailbox(listener, [setup], "work")).toBe("home");
  expect(editorMailbox({ ...listener, setup }, [], "work")).toBe("home");
  expect(
    editorMailbox(
      {
        ...listener,
        setup: {
          ...setup,
          trigger: "mail.received",
          mailboxId: undefined,
          filters: [],
        },
      },
      [setup],
      "work",
    ),
  ).toBeUndefined();
  expect(
    editorMailbox(
      { ...mail, trigger: "notes.created", mailboxId: undefined },
      [],
      "work",
    ),
  ).toBeUndefined();
});
