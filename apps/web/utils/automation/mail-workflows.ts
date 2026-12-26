import { sharedMailParticipants } from "./mail-delivery-scope";
import { listensFor, filterGroups, negated, joinFor } from "./trigger-logic";
import { exclusiveInstruction, replaceVisibleRules } from "./rule-priority";
import { isAutomationRule } from "@/utils/rule/scope";
import { ActionType, SystemType } from "@/generated/prisma/enums";
import { isConversationStatusType } from "@/utils/reply-tracker/conversation-status-config";
import { sortRulesByCanonicalOrder } from "@/utils/rule/sort";
import type { RuleWithActions } from "@/utils/types";
import { mailKind } from "./action-catalog";
import { decodeWorkspaceAction } from "./mail-action";
import {
  automaticRule,
  couldMatchFilters,
  workflowSchema,
  type Workflow,
  type RuleAction,
} from "./workspace";

// Provider rows retain their IDs for split inboxes, label IDs, learned sender
// patterns and execution history. The workspace book owns the workflow once
// imported. Keep the link after removal so discovery cannot resurrect a rule.
export type MailOrigins = Record<string, string>;

// Imported provider definitions get an ordinary, editable group exactly once.
// After import neither matching nor label replacement consults their system type.
const importedGroup = "Conversation status";

export function groupImportedRules(rules: Workflow[], origins: MailOrigins) {
  return rules.map((rule) =>
    rule.mailboxId &&
    origins[rule.id] === rule.mailboxId &&
    rule.exclusiveGroup === undefined &&
    rule.matchPolicy === "first"
      ? { ...rule, exclusiveGroup: importedGroup }
      : rule,
  );
}

export const incomingOnly = {
  field: "direction",
  operator: "equals",
  value: "Incoming",
} as const;

// Show the default direction in each alternative. Prepending it once
// would leave every subsequent OR branch free to match sent mail.
export function withIncomingScope(
  filters: Workflow["filters"],
): Workflow["filters"] {
  if (!filters.length) return [incomingOnly];
  return filterGroups(filters).flatMap(([first, ...rest], index) => {
    if ([first, ...rest].some((f) => f.field === "direction"))
      return [first, ...rest];
    return [
      index ? { ...incomingOnly, join: "or" as const } : incomingOnly,
      index ? { ...first, join: joinFor(false, negated(first.join)) } : first,
      ...rest,
    ];
  });
}

export function importMailboxRules(
  current: {
    rules: Workflow[];
    mailOrigins?: MailOrigins;
    since: Record<string, number>;
  },
  rows: RuleWithActions[],
) {
  const mailOrigins = { ...current.mailOrigins };
  const since = { ...current.since };
  const additions: Workflow[] = [];
  const ids = new Set(current.rules.map((r) => r.id));
  for (const row of sortRulesByCanonicalOrder(rows)) {
    if (Object.hasOwn(mailOrigins, row.id) || ids.has(row.id)) continue;
    const rule = mailboxWorkflow(row);
    if (!rule) continue;
    mailOrigins[row.id] = row.emailAccountId;
    additions.push(rule);
    // Let existing labels and drafts finish catch-up. Actions that change
    // mailbox state or another tab start with newly received mail only.
    since[row.id] = rule.actions.every(
      (a) =>
        !a.target && (a.kind === "mail.label" || a.kind === "mail.draftReply"),
    )
      ? 0
      : Date.now();
  }
  return additions.length || !current.mailOrigins
    ? { rules: [...current.rules, ...additions], mailOrigins, since }
    : null;
}

export function mailboxWorkflow(row: RuleWithActions): Workflow | undefined {
  if (
    !isAutomationRule(row) ||
    row.organizationRuleId ||
    row.from ||
    row.to ||
    row.subject ||
    row.body ||
    row.categoryFilterType ||
    !row.automate
  )
    return;
  const status = isConversationStatusType(row.systemType)
    ? row.systemType
    : undefined;
  const actions: RuleAction[] = [];
  for (const action of row.actions) {
    if (action.delayInMinutes || action.staticAttachments) return;
    if (action.type === ActionType.LABEL && action.label) {
      actions.push({
        kind: "mail.label",
        label: action.label,
      });
    } else if (
      action.type === ActionType.DRAFT_EMAIL &&
      !action.content &&
      !action.to &&
      !action.cc &&
      !action.bcc
    ) {
      actions.push({ kind: "mail.draftReply", threadDraft: true });
    } else if (action.type === ActionType.MOVE_FOLDER && action.folderId) {
      actions.push({ kind: "mail.move", folder: action.folderId });
    } else {
      const kind = mailKind(action.type);
      if (
        kind === "mail.archive" ||
        kind === "mail.read" ||
        kind === "mail.star" ||
        kind === "mail.spam" ||
        kind === "mail.digest"
      ) {
        actions.push({ kind });
        continue;
      }
      const step = decodeWorkspaceAction(action);
      if (!step) return;
      actions.push(step);
    }
  }
  // The former conversation gate was implicit. Keep its scope in the user's
  // editable condition so it can be refined or removed like any other text.
  const prompt = [
    row.instructions?.trim(),
    status &&
      "Only match personal or professional conversations between people. Exclude automated mail, bulk announcements, receipts and system alerts. Consider all outstanding requests in the thread.",
    status && exclusiveInstruction,
  ]
    .filter(Boolean)
    .join("\n\n");
  if (!prompt && row.groupId) return;
  return workflowSchema.safeParse({
    id: row.id,
    mailboxId: row.emailAccountId,
    enabled: row.enabled,
    name: row.name,
    trigger: "mail.inbox",
    filters: [
      ...(!status || status === SystemType.FYI ? [incomingOnly] : []),
      ...(status === SystemType.AWAITING_REPLY || status === SystemType.ACTIONED
        ? [{ field: "mailStage", operator: "equals", value: "Live" }]
        : []),
      ...(row.runOnThreads
        ? []
        : [
            { field: "thread", operator: "equals", value: "New or continuing" },
          ]),
    ],
    ...(prompt && {
      prompt,
      promptSteps: ["match"],
      matchPolicy: status ? "first" : "all",
      ...(status && { exclusiveGroup: importedGroup }),
    }),
    actions,
  }).data;
}

export function mailboxCandidates(
  book: { enabled: boolean; rules: Workflow[] },
  mailboxId: string,
  direction: "Incoming" | "Outgoing",
  mailStage = "Live",
) {
  if (!book.enabled) return [];
  const shared =
    mailStage === "Live"
      ? sharedMailParticipants(book.rules, mailboxId, direction)
      : undefined;
  return book.rules.filter(
    (rule) =>
      shared?.has(rule.id) ||
      (listensFor(rule, "mail.inbox") &&
        rule.mailboxId === mailboxId &&
        automaticRule(rule) &&
        couldMatchFilters(rule, { direction, mailStage }, "mail.inbox")),
  );
}

export function providerLabelId(
  origin: RuleWithActions | undefined,
  label: string | undefined,
) {
  return origin?.actions.find(
    (a) => a.type === ActionType.LABEL && a.label === label,
  )?.labelId;
}

export function rulesInMailbox(rules: Workflow[], mailboxId?: string) {
  return rules.filter(
    (rule) => !rule.mailboxId || rule.mailboxId === mailboxId,
  );
}

// Replace only visible slots. Reordering a mailbox must not remove any other
// inbox's workflows or change their relative priority.
export function replaceMailboxRules(
  all: Workflow[],
  mailboxId: string,
  visible: Workflow[],
) {
  return replaceVisibleRules(
    all,
    (rule) => !rule.mailboxId || rule.mailboxId === mailboxId,
    visible,
  );
}
