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
  actionGroups,
  type ActionGroup,
  actionProblem,
  commandDefaults,
} from "./workspace";
import { schedulerRule } from "@/utils/messages/commands";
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
      {
        ...newAction("messages.text"),
        target: "chat-3",
        transform: { prompt: "One sentence", historyLimit: 10 },
      },
      { ...newAction("calendars.invite"), target: "chat-4" },
      {
        kind: "contacts.save",
        fromPrompt: true,
        includeProfiles: true,
        target: "chat-5",
        transform: {
          prompt: "Get contacts",
          format: "contacts",
          historyLimit: 100,
        },
      },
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
    const menu = (Object.keys(actionGroups) as ActionGroup[]).flatMap(
      actionsFor,
    );
    expect(new Set(menu)).toEqual(new Set(actionKinds));
    for (const kind of menu) {
      const action = newAction(kind);
      if (kind === "general.operation")
        action.operation = { name: "contacts.search", input: "{}" };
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
      if (taskPolicyKey(kind) || kind === "tasks.calendar")
        action.target = "task";
      if (action.timer) action.timer.name = "Follow up";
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
  it("offers only input-returning rules in the scheduler, even after renames or action swaps", () => {
    const original = commandDefaults[2];
    expect(schedulerRule("/draft a short reply", [original])?.argument).toBe(
      "a short reply",
    );
    const renamed = { ...original, command: "/compose", id: "copy" };
    expect(schedulerRule("/compose", [renamed])?.rule).toBe(renamed);
    expect(schedulerRule("/draft", [renamed])).toBeNull();
    for (const action of [
      newAction("messages.later"),
      newAction("notes.create"),
    ]) {
      expect(
        schedulerRule("/draft", [
          { ...original, actions: [...original.actions, action] },
        ]),
      ).toBeNull();
    }
    expect(
      schedulerRule("/draft", [{ ...original, enabled: false }]),
    ).toBeNull();
  });
  it("keeps entered label and instruction values on alternate triggers and revokes copied approvals", () => {
    const messages = {
      ...defaultEditorRule("messages"),
      actions: [{ kind: "messages.label" as const, label: "For later" }],
    };
    expect(switchTrigger(messages, "messages.hotkey").actions).toEqual([
      { kind: "messages.label", label: "For later" },
    ]);
    const tasks = {
      ...defaultEditorRule("tasks"),
      actions: [
        { ...newAction("tasks.instruction"), text: "Preserve quoted dates" },
      ],
    };
    const command = switchTrigger(tasks, "tasks.command");
    expect(command.actions).toEqual([
      { kind: "tasks.instruction", text: "Preserve quoted dates", value: 0 },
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
      "messages.text",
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
