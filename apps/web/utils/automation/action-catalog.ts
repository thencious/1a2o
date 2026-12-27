import { getIntegrationActionLabel } from "@/utils/mcp/tool-specs";
import { ActionType } from "@/generated/prisma/enums";
import { taskActionNames, type TaskRule } from "@/utils/todo/task-rules";
import type { ActionKind, Domain, RuleAction } from "./workspace";

// A destination owns its actions. A trigger only supplies a possible default target.
export const mailOperations = {
  "mail.label": { type: ActionType.LABEL, name: "Label as" },
  "mail.move": {
    type: ActionType.MOVE_FOLDER,
    name: "Move to folder",
  },
  "mail.draftReply": {
    type: ActionType.DRAFT_EMAIL,
    name: "Draft reply",
    body: true,
  },
  "mail.archive": { type: ActionType.ARCHIVE, name: "Archive" },
  "mail.delete": { type: ActionType.DELETE, name: "Delete", approval: true },
  "mail.read": { type: ActionType.MARK_READ, name: "Mark read" },
  "mail.star": { type: ActionType.STAR, name: "Star" },
  "mail.reply": {
    type: ActionType.REPLY,
    name: "Reply",
    body: true,
    approval: true,
  },
  "mail.send": {
    type: ActionType.SEND_EMAIL,
    name: "Send email",
    body: true,
    approval: true,
    recipient: true,
    standalone: true,
  },
  "mail.forward": {
    type: ActionType.FORWARD,
    name: "Forward",
    approval: true,
    recipient: true,
  },
  "mail.spam": { type: ActionType.MARK_SPAM, name: "Mark spam" },
  "mail.webhook": {
    type: ActionType.CALL_WEBHOOK,
    name: "Call webhook",
    approval: true,
    standalone: true,
  },
  "mail.integration": {
    type: ActionType.INTEGRATION,
    name: getIntegrationActionLabel(),
    approval: true,
    standalone: true,
  },
  "mail.notify": {
    type: ActionType.NOTIFY_SENDER,
    name: "Notify cold email sender",
    approval: true,
  },
  "mail.digest": { type: ActionType.DIGEST, name: "Include in digest" },
  "mail.chatDraft": {
    type: ActionType.DRAFT_MESSAGING_CHANNEL,
    name: "Draft reply in chat",
    body: true,
    approval: true,
    channel: true,
  },
  "mail.chatNotify": {
    type: ActionType.NOTIFY_MESSAGING_CHANNEL,
    name: "Notify in chat",
    approval: true,
    channel: true,
  },
} as const;
export type MailOperation = keyof typeof mailOperations;
export const mailKinds = Object.keys(mailOperations) as MailOperation[];
export function mailKind(type: string) {
  return mailKinds.find((k) => mailOperations[k].type === type);
}
export function isMailOperation(kind: string): kind is MailOperation {
  return Object.hasOwn(mailOperations, kind);
}
export function mailFields(kind: MailOperation): {
  body?: true;
  recipient?: true;
  approval?: true;
  standalone?: true;
  channel?: true;
} & { type: ActionType; name: string } {
  return mailOperations[kind];
}
export function needsEmail(kind: MailOperation) {
  return !mailFields(kind).standalone;
}
export function needsApproval(kind: string) {
  return (
    kind === "general.operation" ||
    kind === "agents.send" ||
    kind === "messages.send" ||
    (isMailOperation(kind) && !!mailFields(kind).approval)
  );
}
export const mailNames = Object.fromEntries(
  mailKinds.map((k) => [k, mailOperations[k].name]),
) as Record<MailOperation, string>;
type Policy = TaskRule["action"];
type PolicyKind = `tasks.${Policy}`;
export const taskPolicyNames = Object.fromEntries(
  Object.entries(taskActionNames).map(([key, name]) => [`tasks.${key}`, name]),
) as Record<PolicyKind, string>;
export function taskPolicyKey(kind: string): Policy | undefined {
  return Object.hasOwn(taskPolicyNames, kind)
    ? (kind.slice("tasks.".length) as Policy)
    : undefined;
}

export function labelsSource(action: RuleAction, source: Domain) {
  return !action.target && action.kind === `${source}.label`;
}

export function returnsText(kind: ActionKind) {
  return (
    kind === "general.input" ||
    kind === "general.show" ||
    kind === "general.chat"
  );
}

export function conversationCommand(kind: string) {
  return kind === "messages.later" || kind === "calendars.invite";
}
export function needsConversation(kind: string) {
  return (
    conversationCommand(kind) ||
    kind === "messages.text" ||
    kind === "messages.send" ||
    kind === "messages.label"
  );
}

export function usesConversationTarget(action: RuleAction) {
  return (
    needsConversation(action.kind) ||
    (action.kind === "contacts.save" && !!action.fromPrompt)
  );
}
