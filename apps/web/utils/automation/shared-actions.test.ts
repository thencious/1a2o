import { ActionType } from "@/generated/prisma/enums";
import {
  mailKinds,
  mailOperations,
  taskPolicyKey,
  needsEmail,
  needsConversation,
  isMailOperation,
  needsApproval,
} from "./action-catalog";
import {
  actionsFor,
  actionProblem,
  inlineCommand,
  commandDefaults,
} from "./workspace";
import { describe, it, expect } from "vitest";
import {
  actionKinds,
  actionDomain,
  actionNames,
  domains,
  newAction,
  workflowSchema,
  type RuleAction,
} from "./workspace";
import { blankWorkflow } from "./examples";
import { taskActionNames } from "@/utils/todo/task-rules";
import {
  encodeWorkspaceAction,
  decodeWorkspaceAction,
  mailActionProblem,
} from "./mail-action";
import {
  defaultEditorRule,
  resetApprovals,
  switchTrigger,
} from "./rule-editor";

describe("Action destinations are independent of where a rule starts", () => {
  it("includes the complete mail, tag and task catalogs", () => {
    expect(mailKinds.map((k) => mailOperations[k].type).sort()).toEqual(
      Object.values(ActionType).sort(),
    );
    const mail = actionKinds
      .filter((k) => actionDomain(k) === "mail")
      .map((k) => actionNames[k]);
    expect(mail).toEqual(
      expect.arrayContaining([
        "Archive",
        "Mark read",
        "Star",
        "Draft reply",
        "Reply",
        "Send email",
        "Move to folder",
        "Call webhook",
        "Forward",
        "Mark spam",
        "Label as",
      ]),
    );
    expect(actionKinds).toEqual(
      expect.arrayContaining([
        "messages.label",
        "calendars.label",
        ...Object.keys(taskActionNames).map((name) => `tasks.${name}`),
      ]),
    );
  });
  it("keeps a selected conversation action when changing trigger and across native mail persistence", () => {
    const actions: RuleAction[] = [
      { ...newAction("messages.reply"), target: "chat-3" },
      { ...newAction("calendars.invite"), target: "chat-4" },
      { ...newAction("contacts.extract"), target: "chat-5" },
      { ...newAction("messages.later"), target: "chat-6" },
    ];
    for (const action of actions) {
      const db = encodeWorkspaceAction(action);
      expect(decodeWorkspaceAction(db)).toEqual(action);
      expect(mailActionProblem(db)).toBeUndefined();
    }
    for (const source of domains) {
      const rule = { ...blankWorkflow(source), name: "Operations", actions };
      const command = {
        ...switchTrigger(rule, `${source}.command`),
        command: "/followup",
      };
      expect(command.actions).toEqual(actions);
      expect(workflowSchema.safeParse(command).success).toBe(true);
      expect(workflowSchema.safeParse(rule).success).toBe(true);
    }
  });
  it.each(
    domains,
  )("allows every destination and preserves its settings on %s", (source) => {
    const base = {
      ...blankWorkflow(source),
      name: "Shared",
      trigger: `${source}.command` as const,
      command: "/example",
    };
    const menu = domains.flatMap(actionsFor);
    expect(new Set(menu)).toEqual(new Set(actionKinds));
    for (const kind of menu) {
      const action = newAction(kind);
      if (needsConversation(kind)) action.target = "chat";
      if (kind === "calendars.label") action.target = "calendar:event";
      if (
        kind === "messages.label" ||
        kind === "calendars.label" ||
        kind === "mail.label"
      )
        action.label = "Work";
      if (kind === "mail.draft" || isMailOperation(kind))
        action.target = "inbox";
      if (isMailOperation(kind) && needsEmail(kind)) action.messageId = "mail";
      if (kind === "mail.chatDraft" || kind === "mail.chatNotify")
        action.channel = "channel";
      if (kind === "mail.move") action.folder = "folder";
      if (kind === "mail.webhook") action.url = "https://example.org/notify";
      if (
        kind === "mail.draft" ||
        kind === "mail.send" ||
        kind === "mail.forward"
      )
        action.recipient = "pat@example.org";
      if (kind === "notes.append") action.target = "log";
      if (kind === "agents.draft" || kind === "agents.send") {
        action.target = "agent";
        action.text = "Review {title}.";
      }
      if (taskPolicyKey(kind)) action.target = "task";
      if (kind === "tasks.instruction")
        action.text = "Use the sender's time zone.";
      if (needsApproval(kind)) {
        expect(actionProblem(action, source, true), kind).toContain("Confirm");
        action.approved = true;
      }
      const stored = workflowSchema.safeParse({ ...base, actions: [action] });
      expect(stored.success, `${kind} ${stored.error?.message}`).toBe(true);
      expect(stored.data?.actions[0], kind).toEqual(action);
      expect(
        decodeWorkspaceAction(encodeWorkspaceAction(action)),
        kind,
      ).toEqual(action);
    }
  });
  it("only takes over a composer for a single command on the selected conversation", () => {
    for (const rule of commandDefaults) {
      expect(inlineCommand(rule)).toBe(true);
      expect(
        inlineCommand({
          ...rule,
          actions: [...rule.actions, newAction("notes.create")],
        }),
      ).toBe(false);
      expect(
        inlineCommand({
          ...rule,
          actions: [{ ...rule.actions[0], target: "other" }],
        }),
      ).toBe(false);
      expect(inlineCommand({ ...rule, prompt: "If urgent" })).toBe(false);
    }
  });
  it("keeps entered label and instruction values on alternate triggers and revokes copied approvals", () => {
    const messages = { ...defaultEditorRule("messages"), label: "For later" };
    expect(switchTrigger(messages, "messages.hotkey").actions).toEqual([
      { kind: "messages.label", label: "For later" },
    ]);
    const tasks = {
      ...defaultEditorRule("tasks"),
      prompt: "Preserve quoted dates",
    };
    const command = switchTrigger(tasks, "tasks.command");
    expect(command.actions).toEqual([
      { kind: "tasks.instruction", text: tasks.prompt },
    ]);
    expect(command.prompt).toBeUndefined();
    const prior: RuleAction[] = [
      { kind: "mail.send", approved: true },
      { kind: "agents.send", approved: true },
    ];
    expect(resetApprovals(prior).every((a) => a.approved === false)).toBe(true);
    expect(prior.every((a) => a.approved)).toBe(true);
  });
  it("preserves an explicit address or sender and rejects free-form content in a delivery field", () => {
    const send: RuleAction = {
      ...newAction("mail.send"),
      target: "owned",
      approved: true,
      recipient: "pat@example.org, {email}",
    };
    expect(actionProblem(send, "messages")).toBeUndefined();
    for (const key of ["recipient", "cc", "bcc"]) {
      expect(
        actionProblem({ ...send, [key]: "{title}" }, "messages"),
      ).toContain("email addresses");
    }
  });
  it("never applies a target-specific action to a guessed item", () => {
    const base = { ...blankWorkflow("notes"), name: "Process" };
    for (const kind of [
      "mail.archive",
      "mail.reply",
      "messages.label",
      "calendars.label",
      "messages.reply",
      "contacts.extract",
      "calendars.invite",
      "messages.later",
    ] as const) {
      const rule = { ...base, actions: [newAction(kind)] };
      expect(workflowSchema.safeParse(rule).success, kind).toBe(false);
    }
    const archive = {
      ...newAction("mail.archive"),
      target: "owned-mailbox",
      messageId: "receipt-id",
    };
    expect(
      workflowSchema.safeParse({ ...base, actions: [archive] }).success,
    ).toBe(true);
    expect(
      workflowSchema.safeParse({
        ...base,
        actions: [{ ...archive, messageId: undefined }],
      }).success,
    ).toBe(false);
  });
});
