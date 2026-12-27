import { cooldownSchema, withCooldown } from "./cooldown";
import {
  normalizeScope,
  scopeNames,
  scopeProblem,
  sharedConversation,
  stepConversation,
} from "./prompt-scope";
import { isLabelAction, ruleGroupProblem } from "./rule-labels";
import { cleanGroupName, groupNameLimit, matchPolicies } from "./rule-priority";
import {
  returnsText,
  mailFields,
  mailNames,
  taskPolicyNames,
  needsConversation,
  isMailOperation,
  needsApproval,
  needsEmail,
  taskPolicyKey,
} from "./action-catalog";
import {
  getOnlyIntegrationToolSpec,
  getIntegrationToolSpec,
  buildDefaultIntegrationArgs,
} from "@/utils/mcp/tool-specs";
import {
  promptFields,
  resultReferenceIssue,
  resolveField,
  templatePattern,
  fieldText,
} from "./operation-input";
import { commandPrompts, replyPrompt } from "@/utils/messages/command-prompts";
import { z } from "zod";
import {
  mailEventNames,
  eventTitle,
  visibleGroups,
  filterValueLabel,
  filterFieldLabel,
} from "./mail-triggers";
import {
  filterJoins,
  alternative,
  triggerGroups,
  triggersFor,
  listensFor,
  maxFilters,
  negated,
  testFilters,
  type TriggerFilter,
} from "./trigger-logic";
import {
  contactChoices,
  contactFieldNames,
  type ContactProperties,
} from "./contact-fields";
import { timerSpec, timerId, timerProblem } from "./timers";
import {
  activationConflict,
  boundTrigger,
  hotkeyTrigger,
  manualTrigger,
  canonicalHotkey,
} from "./activation";

const tabNames = {
  mail: "Mail",
  messages: "Messages",
  calendars: "Calendars",
  tasks: "Tasks",
  notes: "Notes",
  agents: "Agents",
  contacts: "Contacts",
} as const;
// All owns shared bindings, but it isn't a data source or a destination.
export type TabDomain = keyof typeof tabNames;
export const domains = Object.keys(tabNames) as TabDomain[];
export const tabSchema = z.enum(domains);
export const domainNames = { all: "All", ...tabNames } as const;
export type Domain = keyof typeof domainNames;
export const automationDomains = Object.keys(domainNames) as Domain[];
export const domainSchema = z.enum(automationDomains);

const events = {
  "all.slash": "Unmatched slash command",
  ...mailEventNames,
  "mail.inbox": "Email event",
  "messages.received": "New message",
  "calendars.synced": "Calendar event synced",
  "calendars.created": "New calendar event",
  "calendars.changed": "Upcoming event changes",
  "calendars.scheduled": "Event scheduled or rescheduled",
  "tasks.created": "New task",
  "tasks.confirmed": "Task title confirmed",
  "tasks.review": "Update task clicked",
  "tasks.analysis": "Before task analysis",
  "tasks.calendar": "Task ready for calendar",
  "tasks.conflict": "Calendar conflict found",
  "tasks.changed": "Task title or deadline changes",
  "tasks.completed": "Task completed",
  "tasks.scheduled": "Deadline set or changed",
  "notes.created": "New note",
  "notes.changed": "Note edited",
  "notes.checklist": "Unchecked item added",
  "agents.run": "Run manually",
  "agents.completed": "Agent finishes a turn",
  "agents.waiting": "Agent needs my input",
  "contacts.created": "New contact",
  "contacts.changed": "Contact details change",
} as const;
type Binding = `${Domain}.${"command" | "hotkey" | "highlight" | "timer"}`;
export type Trigger = keyof typeof events | Binding;
export const triggers: Record<Trigger, string> = {
  ...events,
  ...(Object.fromEntries(
    automationDomains.flatMap((d) => [
      [`${d}.highlight`, "Highlight button"],
      [`${d}.command`, "Typed text"],
      [`${d}.hotkey`, "Hotkey"],
      [`${d}.timer`, "Timer fires"],
    ]),
  ) as Record<Binding, string>),
};
export const triggerKeys = Object.keys(triggers) as Trigger[];
export function triggerDomain(trigger: Trigger) {
  return trigger.split(".")[0] as Domain;
}
export function timerTrigger(trigger: Trigger) {
  return trigger.endsWith(".timer");
}

export const actionGroups = { general: "General", ...tabNames };
export type ActionGroup = keyof typeof actionGroups;
export const actionNames = {
  "general.input": "Return to input",
  "general.show": "Show result",
  "general.chat": "Run AI command",
  "general.timer": "Set timer",
  "general.operation": "Use app function",
  ...mailNames,
  "mail.draft": "Create email draft",
  "messages.label": "Label as",
  "messages.text": "Prepare message",
  "messages.send": "Send message",
  "messages.later": "Open message scheduler",
  "calendars.label": "Label as",
  "calendars.event": "Prepare event",
  "calendars.invite": "Edit meeting invitation",
  "tasks.create": "Create task",
  "tasks.calendar": "Sync task to calendar",
  ...taskPolicyNames,
  "notes.create": "Create note",
  "notes.append": "Append to note",
  "agents.draft": "Draft command",
  "agents.send": "Send command",
  "contacts.save": "Save contact details",
} as const;
export const draftKinds = [
  "messages.text",
  "general.input",
  "general.show",
  "general.chat",
  "general.operation",
  "messages.later",
  "calendars.invite",
  "calendars.event",
  "agents.draft",
] as const satisfies readonly (keyof typeof actionNames)[];
export type ActionKind = keyof typeof actionNames;
export const actionKinds = Object.keys(actionNames) as ActionKind[];
export const actionDomain = (kind: ActionKind) =>
  kind.split(".")[0] as ActionGroup;
export function actionsFor(domain: ActionGroup) {
  return actionKinds.filter((kind) => actionDomain(kind) === domain);
}
export function triggersAgentLoop(
  kind: ActionKind,
  source: Domain,
  manual: boolean,
) {
  return kind === "agents.send" && source === "agents" && !manual;
}

export const promptFormats = {
  task: "Task timing and work estimate",
  contacts: "Contact details",
  invitation: "Meeting invitation",
} as const;
const format = z
  .enum(Object.keys(promptFormats) as (keyof typeof promptFormats)[])
  .optional();
export const filterFields = {
  any: "Title or text",
  title: "Title",
  text: "Text",
  account: "Account",
  network: "App or provider",
  sender: "Sender or name",
  email: "Email address",
  ...contactFieldNames,
  timing: "Timing",
  labels: "Label",
  direction: "Email event",
  thread: "Thread",
  mailStage: "Processing",
};
export const operators = {
  contains: "contains",
  excludes: "does not contain",
  equals: "equals",
  starts: "starts with",
  ends: "ends with",
};
const comparison = z.object({
  field: z.enum(Object.keys(filterFields) as (keyof typeof filterFields)[]),
  operator: z.enum(Object.keys(operators) as (keyof typeof operators)[]),
  value: z
    .string()
    .trim()
    .min(1, "Enter a filter value or remove that filter.")
    .max(500),
});
const groupFilters = z
  .array(
    comparison
      .extend({
        join: z.enum(filterJoins).optional(),
      })
      .strict(),
  )
  .max(maxFilters + 1);

export const calendarContextDays = { past: 31, ahead: 31 };
const calendarDays = z
  .object({
    past: z.number().int().nonnegative(),
    ahead: z.number().int().nonnegative(),
  })
  .strict();

// A saved tab name keeps the preview access granted by older rules. Only an
// explicit selection of records authorizes reading their full text.
const linkedTab = z
  .object({
    tab: tabSchema,
    limit: z.number().int().positive(),
    mailboxId: z.string().trim().min(1).max(250).optional(),
    calendarDays: calendarDays.optional(),
    filters: groupFilters.optional(),
  })
  .strict()
  .superRefine((link, ctx) => {
    if (link.calendarDays && link.tab !== "calendars")
      ctx.addIssue({
        code: "custom",
        message: "Only Calendars can select event dates.",
      });
    if (link.mailboxId && link.tab !== "mail")
      ctx.addIssue({
        code: "custom",
        message: "Only Mail can select an inbox.",
      });
    for (const filter of link.filters ?? []) {
      if (!supportsContextFilter(link.tab, filter.field))
        ctx.addIssue({
          code: "custom",
          message: `${domainNames[link.tab]} cannot filter by ${filterFields[filter.field]}.`,
        });
    }
  });
export type LinkedTab = z.infer<typeof linkedTab>;
export type ContextTab = TabDomain | LinkedTab;
export function contextDomain(link: ContextTab) {
  return typeof link === "string" ? link : link.tab;
}
const contextTabs = z
  .array(z.union([tabSchema, linkedTab]))
  .max(domains.length)
  .refine(
    (links) => new Set(links.map(contextDomain)).size === links.length,
    "Choose each context tab only once.",
  )
  .optional();
const promptSettings = z.object({
  format,
  scope: z.enum(scopeNames).transform(normalizeScope).optional(),
  historyLimit: z.number().int().min(0).optional(),
  context: contextTabs,
  skipUnchanged: z.boolean().optional(),
});
export type PromptSettings = z.infer<typeof promptSettings>;

const labelGroupName = z
  .string()
  .trim()
  .min(1, "Name this group.")
  .max(groupNameLimit)
  .transform(cleanGroupName);

export const priorityFields = {
  matchPolicy: z.enum(matchPolicies).optional(),
  exclusiveGroup: labelGroupName.nullish(),
};

export const ruleAction = z
  .object({
    kind: z.enum(actionKinds),
    exclusiveGroup: priorityFields.exclusiveGroup,
    // An unchecked label can keep its group without reserving it.
    labelGroup: labelGroupName.optional(),
    requirePrevious: z.boolean().optional(),
    runLate: z.boolean().optional(),
    timer: timerSpec.optional(),
    operation: z
      .object({
        name: z.string().trim().min(1).max(120),
        input: z.string().max(32_000),
      })
      .strict()
      .optional(),
    transform: z
      .object({
        prompt: z.string().trim().min(1).max(8000),
        ...promptSettings.shape,
      })
      .strict()
      .optional(),
    title: z.string().max(500).optional(),
    text: z.string().max(8000).optional(),
    target: z.string().max(2500).optional(),
    recipient: z.string().max(320).optional(),
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[012])$/)
      .optional(),
    messageId: z.string().trim().min(1).max(2500).optional(),
    label: z.string().trim().max(250).optional(),
    threadDraft: z.boolean().optional(),
    channel: z.string().max(2500).optional(),
    folder: z.string().max(2500).optional(),
    cc: z.string().max(2000).optional(),
    bcc: z.string().max(2000).optional(),
    url: z.string().max(2000).optional(),
    integration: z
      .object({
        name: z.string().max(160),
        tool: z.string().max(160),
        args: z.record(z.string().max(100), z.string().max(4000)),
      })
      .strict()
      .optional(),
    value: z.number().finite().min(0).max(10_080).optional(),
    minutes: z.number().int().min(0).max(525_600).optional(),
    duration: z.number().int().min(5).max(1440).optional(),
    limit: z.number().int().min(1).optional(),
    context: contextTabs,
    approved: z.boolean().optional(),
    fromPrompt: z.boolean().optional(),
    includeProfiles: z.boolean().optional(),
    replaceManual: z.boolean().optional(),
    priority: z.enum(["urgent", "important", "unimportant"]).optional(),
    fallback: z.string().max(2000).optional(),
    offerInviteLink: z.boolean().optional(),
  })
  .strict();
export type RuleAction = z.infer<typeof ruleAction>;

// An action that consumes structured data determines the shape of its input.
// A transformation attached to an action has its own input, independent of
// the prompt shared by the rest of the rule.
export function requiredOutput(action: RuleAction) {
  if (action.kind === "contacts.save" && action.fromPrompt) return "contacts";
  if (action.kind === "tasks.analyze") return "task";
  if (action.kind === "calendars.invite") return "invitation";
}

export function sharedOutput(actions: RuleAction[]) {
  for (const action of actions) {
    const required = !action.transform && requiredOutput(action);
    if (required) return required;
  }
}

export const taskPrompt =
  "Find the earliest actual deadline and any calendar commitment in the task title and notes. Resolve dates from the original task reference in the sender’s timezone. Ignore quoted examples and past events. Never invent a deadline. Preserve explicit time ranges. If no end is stated, allow 30 minutes for an event or 15 minutes for a deadline. Use all-day calendar entries for dates without a clock time.";
export const emailRequest = "May I have your email for a meeting invite?";
export function newAction(kind: ActionKind): RuleAction {
  if (kind === "tasks.calendar") return { kind };
  const policy = taskPolicyKey(kind);
  if (policy === "analyze")
    return { kind, transform: { format: "task", prompt: taskPrompt } };
  if (policy === "urgent" || policy === "remind") return { kind };
  if (policy)
    return {
      kind,
      value: policy === "tomorrow" ? 5 : 0,
    };
  if (isMailOperation(kind)) {
    if (kind === "mail.integration") {
      const spec = getOnlyIntegrationToolSpec();
      if (spec) {
        const args = buildDefaultIntegrationArgs(spec);
        for (const arg of spec.args) {
          if (arg.control.type === "text")
            args[arg.key] = arg.required ? "{title}" : "{text}";
          if (arg.control.type === "select" && arg.aiValue)
            args[arg.key] =
              arg.control.options.find((o) => o.value !== arg.aiValue)?.value ??
              "";
        }
        return {
          kind,
          integration: { name: spec.integration, tool: spec.tool, args },
        };
      }
    }
    if (kind === "mail.send") return { kind, title: "{title}", text: "{text}" };
    if (mailFields(kind).body) return { kind, text: "{text}" };
    return { kind };
  }
  switch (kind) {
    case "messages.label":
    case "calendars.label":
      return { kind };
    case "general.input":
    case "general.chat":
    case "general.show":
      return { kind, text: "{text}" };
    case "general.timer":
      return {
        kind,
        timer: { id: crypto.randomUUID(), name: "", anchor: "now", offset: 60 },
      };
    case "general.operation":
      return { kind, approved: false };
    case "messages.later":
      return { kind, minutes: 60 };
    case "calendars.invite":
      return {
        kind,
        transform: {
          prompt: commandPrompts[kind],
          format: "invitation",
          historyLimit: 50,
        },
        fallback: emailRequest,
      };
    case "calendars.event":
      return {
        kind,
        title: "{title}",
        text: "{text}",
        minutes: 60,
        duration: 30,
      };
    case "notes.append":
      return { kind, text: "{title}\n{text}" };
    case "agents.draft":
    case "agents.send":
      return { kind, text: "", context: [] };
    case "contacts.save":
      return { kind, title: "{sender}", recipient: "{email}" };
    case "messages.send":
    case "messages.text":
      return { kind, text: "{text}" };
    default:
      return { kind, title: "{title}", text: "{text}" };
  }
}

export function actionProblem(
  action: RuleAction,
  source: Domain,
  command = false,
) {
  const { kind } = action;
  if (
    (action.exclusiveGroup !== undefined || action.labelGroup) &&
    !isLabelAction(action)
  )
    return "Choose a group only for Label as.";
  if (action.labelGroup && action.exclusiveGroup)
    return "Choose only one group for this label.";
  if (kind === "general.timer") return timerProblem(action.timer, source);
  if (action.timer) return "Only Set timer can specify a schedule.";
  if (returnsText(kind))
    return action.text?.trim()
      ? undefined
      : "Enter the text or field to return.";
  if (kind === "general.operation") {
    if (!action.operation?.name) return "Choose an app function.";
    if (
      source === "agents" &&
      !command &&
      action.operation.name === "agents.command"
    )
      return "Automatic agent events cannot start another agent command.";
    try {
      const input = JSON.parse(action.operation.input);
      if (!input || Array.isArray(input) || typeof input !== "object")
        return "Enter an object for the function inputs.";
      for (const group of [input.chatIds, input.contactKeys]) {
        if (
          Array.isArray(group) &&
          (group.length < 2 ||
            group.some((value) => !value) ||
            new Set(group).size !== group.length)
        )
          return "Choose at least two distinct entries to combine.";
      }
    } catch {
      return "Check the app function inputs.";
    }
    if (!action.approved) return "Confirm this app function and its inputs.";
  }
  if (triggersAgentLoop(kind, source, command))
    return "An automatic agent event cannot start another agent turn. Use Draft command or a manual trigger.";
  if (
    needsConversation(kind) &&
    source !== "messages" &&
    !action.target?.trim()
  )
    return "Choose a conversation.";
  if (
    kind === "calendars.label" &&
    source !== "calendars" &&
    !action.target?.trim()
  )
    return "Choose a calendar event.";
  if (kind === "calendars.label" || kind === "messages.label") {
    if (!action.label?.trim() || action.label.length > 60)
      return "Enter a label up to 60 characters.";
  }
  if (isMailOperation(kind)) {
    const { body, channel, recipient } = mailFields(kind);
    if (!action.target?.trim() && source !== "mail") return "Choose a mailbox.";
    if (
      needsEmail(kind) &&
      (action.target || source !== "mail") &&
      !action.messageId
    )
      return "Choose the email to apply this action to.";
    if (action.messageId && !action.target)
      return "Choose a mailbox for this email.";
    if (channel && !action.channel?.trim())
      return "Choose a connected chat channel.";
    if (kind === "mail.label" && !action.label?.trim())
      return "Choose a label.";
    if (kind === "mail.move" && !action.folder?.trim())
      return "Choose a destination folder.";
    if (action.threadDraft && kind !== "mail.draftReply")
      return "Use thread drafting on a reply draft.";
    if (body && !action.threadDraft && !action.text?.trim())
      return "Enter an email body.";
    if (kind === "mail.send" && !action.title?.trim())
      return "Enter a subject.";
    if (recipient && !action.recipient?.trim()) return "Enter a recipient.";
    const destinations = [recipient && action.recipient, action.cc, action.bcc];
    if (
      destinations.some(
        (field) =>
          field &&
          field.trim().length > 0 &&
          field
            .split(/[,;]/)
            .some(
              (entry) =>
                entry.trim() !== "{email}" &&
                !z.email().safeParse(entry.trim()).success,
            ),
      )
    )
      return "Use email addresses or {email} separated by commas.";
    if (
      kind === "mail.webhook" &&
      !z.url({ protocol: /^https?$/ }).safeParse(action.url).success
    )
      return "Enter a valid webhook URL.";
    if (kind === "mail.integration") {
      const spec = getIntegrationToolSpec(
        action.integration?.name,
        action.integration?.tool,
      );
      if (!spec || !action.integration)
        return "Choose an integration and action.";
      const args = action.integration.args;
      const missing = spec.args.find(
        (arg) => arg.required && !args[arg.key]?.trim(),
      );
      if (missing)
        return `Enter ${missing.label.toLowerCase()} for the integration.`;
    }
    if (needsApproval(kind) && !action.approved)
      return "Confirm this action for the selected destination.";
  }
  const policy = taskPolicyKey(kind);
  if (policy || kind === "tasks.calendar") {
    if (!action.target && source !== "tasks") return "Choose a task.";
    if (policy === "instruction" && !action.text?.trim())
      return "Enter the task analysis instruction.";
    if (
      policy === "tomorrow" &&
      (action.value === undefined ||
        !Number.isInteger(action.value) ||
        action.value > 23)
    )
      return "Choose a cutoff hour from 0 to 23.";
  }
  switch (action.kind) {
    case "agents.draft":
    case "agents.send":
      if (!action.target) return "Choose an agent conversation.";
      if (!action.text?.trim()) return "Enter a command.";
      if (action.kind === "agents.send" && !action.approved)
        return "Confirm that this automation can send the command to the selected agent.";
      if (
        action.kind === "agents.send" &&
        !action.text.replace(templatePattern, "").trim()
      )
        return "Write the instruction yourself. Use the item only as context.";
      break;
    case "notes.append":
      if (!action.target && source !== "notes") return "Choose a note.";
      if (!action.text?.trim()) return "Enter text to append.";
      break;
    case "mail.draft":
      if (!action.text?.trim()) return "Enter an email body.";
      if (!action.target && source !== "mail")
        return "Choose a sending account.";
      if (!action.recipient?.trim()) return "Enter a recipient.";
      break;
    case "contacts.save":
      if (
        !action.fromPrompt &&
        (!action.title?.trim() || !action.recipient?.trim())
      )
        return "Enter the contact name and email.";
      break;
    case "messages.send":
    case "messages.text":
      if (kind === "messages.send" && !action.approved)
        return "Confirm that this automation can send a message to this conversation.";
      if (!action.text?.trim()) return "Enter a message.";
      break;
    case "messages.later":
      if (!action.minutes || action.minutes > 10_080)
        return "Choose a delay of 1 minute to 7 days.";
      break;
    case "calendars.invite":
      if (!action.fallback?.trim())
        return "Enter a draft for missing email addresses.";
      break;
  }
  return;
}
export const filterOptions: Partial<
  Record<keyof typeof filterFields, string[]>
> = {
  ...contactChoices,
  timing: ["Timed", "All day"],
  direction: ["Incoming", "Outgoing"],
  thread: ["New or continuing", "Other reply"],
  mailStage: ["Live", "Historical"],
};
export function supportsFilter(trigger: Trigger, field: string) {
  if (field === "thread" || field === "mailStage")
    return trigger === "mail.inbox";
  if (field === "labels")
    return ["mail.received", "mail.sent", "mail.inbox", "mail.timer"].includes(
      trigger,
    );
  if (field === "direction")
    return trigger === "mail.inbox" || trigger === "mail.timer";
  return supportsContextFilter(triggerDomain(trigger), field);
}
export function supportsContextFilter(domain: Domain, field: string) {
  if (Object.hasOwn(contactFieldNames, field)) return domain === "contacts";
  if (field === "account")
    return ["mail", "messages", "contacts", "calendars"].includes(domain);
  if (field === "sender")
    return ["mail", "messages", "contacts"].includes(domain);
  if (field === "network")
    return ["messages", "contacts", "calendars"].includes(domain);
  if (field === "email")
    return ["mail", "contacts", "calendars"].includes(domain);
  if (field === "thread" || field === "mailStage") return false;
  if (field === "labels")
    return ["mail", "messages", "calendars"].includes(domain);
  if (field === "direction") return domain === "mail" || domain === "messages";
  if (field === "timing") return ["tasks", "calendars"].includes(domain);
  return true;
}
// A manual binding, a particular mailbox or a timer has its own identity.
// OR joins ordinary events from the same tab without changing that scope.
export function canCombineEvents(a: Trigger, b: Trigger) {
  return (
    a !== b &&
    triggerDomain(a) === triggerDomain(b) &&
    [a, b].every(
      (t) => !manualTrigger(t) && !timerTrigger(t) && t !== "mail.inbox",
    )
  );
}

export function triggerProblem(
  rule: Pick<Workflow, "trigger" | "filters" | "orTriggers" | "includePast">,
) {
  const legacy = rule.orTriggers?.some((t) => typeof t === "string");
  if (legacy && triggersFor(rule).length !== (rule.orTriggers?.length ?? 0) + 1)
    return "Choose different events when sharing the same conditions.";
  if (
    alternative(rule.filters[0]?.join) ||
    rule.orTriggers?.some(
      (t) => typeof t !== "string" && alternative(t.filters[0]?.join),
    )
  )
    return "The first filter must start with AND or AND NOT.";
  if (
    (rule.includePast &&
      rule.trigger !== "tasks.scheduled" &&
      !rule.orTriggers?.some((t) => t === "tasks.scheduled")) ||
    rule.orTriggers?.some(
      (t) =>
        typeof t !== "string" &&
        t.includePast &&
        t.trigger !== "tasks.scheduled",
    )
  )
    return "Past deadlines apply to deadline triggers.";
  const sources = triggersFor(rule);
  if (
    sources.includes("mail.inbox") &&
    sources.some((t) => t === "mail.received" || t === "mail.sent")
  )
    return "Choose one inbox scope for all email events in an automation.";
  const groups = triggerGroups(rule);
  if (
    rule.trigger === "agents.run" &&
    (groups.length > 1 || rule.filters.length)
  )
    return "Run manually has no item to filter.";
  const counts = new Map<Trigger, number>();
  for (const { trigger, filters } of groups) {
    if (trigger !== rule.trigger && !canCombineEvents(rule.trigger, trigger))
      return "Choose events from the same tab and scope.";
    if (filters.some((f) => !supportsFilter(trigger, f.field)))
      return `Choose filters available for “${triggers[trigger]}”.`;
    if (
      filters.length > maxFilters &&
      (trigger !== "mail.inbox" ||
        !filters.some((f) => f.field === "direction"))
    )
      return `Use at most ${maxFilters} filters per group.`;
  }
  const displayed = visibleGroups(rule);
  for (const { trigger } of displayed) {
    const count = (counts.get(trigger) ?? 0) + 1;
    if (count > maxFilters)
      return `Use at most ${maxFilters} groups for the same event.`;
    counts.set(trigger, count);
  }
  const broad = groups.find(
    (g) =>
      !g.filters.length &&
      groups.some(
        (other) =>
          other !== g &&
          other.trigger === g.trigger &&
          (g.includePast || !other.includePast),
      ),
  );
  if (broad)
    return `“${triggers[broad.trigger]}” without conditions would match every time. Add a condition or choose a different event.`;
}
const eventKey = z.enum(triggerKeys);
const eventGroup = z
  .object({
    trigger: eventKey,
    filters: groupFilters,
    includePast: z.boolean().optional(),
  })
  .strict();
// A previously saved rule may have shared up to 16 groups across every
// event in a tab. Editing one group must allow the full expanded rule.
const maxGroups =
  maxFilters *
  Math.max(
    ...domains.map(
      (domain) =>
        Object.keys(events).filter((key) => key.startsWith(`${domain}.`))
          .length,
    ),
  );
const promptStep = z.enum(["match", "write"]);
export type PromptStep = z.infer<typeof promptStep>;
export const maxActions = 9;
export const maxRules = 250;
export const workflowSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    name: z.string().trim().min(1, "Name this automation.").max(100),
    enabled: z.boolean(),
    trigger: eventKey,
    cooldownMs: cooldownSchema,
    orTriggers: z
      .union([
        z
          .array(eventGroup)
          .min(1)
          .max(maxGroups - 1),
        z
          .array(eventKey)
          .min(1)
          .max(triggerKeys.length - 1),
      ])
      .optional(),
    mailboxId: z.string().min(1).max(250).optional(),
    // Return a retargeted rule to its original priority among first-match rules.
    nativeIndex: z.number().int().min(0).max(200).optional(),
    command: z.string().trim().max(100).optional(),
    arguments: z.boolean().optional(),
    prompt: z.string().trim().max(8000).optional(),
    promptSteps: z
      .array(promptStep)
      .min(1)
      .max(2)
      .refine(
        (steps) =>
          steps.every(
            (step, i) => !i || (steps[i - 1] === "match" && step === "write"),
          ),
        "A condition must run before writing.",
      )
      .optional(),
    promptReview: z
      .object({
        token: z.uuid(),
        state: z.enum(["pending", "unclear", "unavailable", "confirm"]),
        enable: z.boolean(),
        question: z.string().trim().min(1).max(300).optional(),
      })
      .strict()
      .optional(),
    ...priorityFields,
    ...promptSettings.shape,
    timerId: timerId.optional(),
    includePast: z.boolean().optional(),
    filters: groupFilters,
    actions: z.array(ruleAction).min(1, "Choose an action.").max(maxActions),
  })
  .strict()
  .superRefine((rule, ctx) => {
    const manual = manualTrigger(rule.trigger);
    if (listensFor(rule, "mail.inbox") !== Boolean(rule.mailboxId))
      ctx.addIssue({
        code: "custom",
        message: "Choose a mailbox for this trigger.",
      });
    const problem = triggerProblem(rule);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
    if (timerTrigger(rule.trigger) !== Boolean(rule.timerId))
      ctx.addIssue({
        code: "custom",
        message: rule.timerId
          ? "Choose Timer fires for this timer."
          : "Choose which timer fires.",
      });
    const issue = activationConflict(rule, []);
    if (issue) ctx.addIssue({ code: "custom", message: issue });
    if (
      !boundTrigger(rule.trigger) &&
      (rule.command !== undefined || rule.arguments !== undefined)
    )
      ctx.addIssue({
        code: "custom",
        message: "Only text and hotkey triggers can use a binding.",
      });
    const groupProblem = ruleGroupProblem(rule);
    if (groupProblem) ctx.addIssue({ code: "custom", message: groupProblem });
    const needsCheck =
      rule.promptReview && rule.promptReview.state !== "confirm";
    const hasPrompt = !!rule.prompt?.trim();
    const source = triggerDomain(rule.trigger);
    const contextIssue = scopeProblem(
      source,
      rule,
      !!sharedConversation(rule.actions),
    );
    if (contextIssue) ctx.addIssue({ code: "custom", message: contextIssue });
    const canWrite =
      hasPrompt && (needsCheck || rule.promptSteps?.includes("write"));
    if (hasPrompt && !needsCheck && !rule.promptSteps?.length)
      ctx.addIssue({
        code: "custom",
        message: "Save this prompt again so it can be checked.",
      });
    if (rule.promptReview && (rule.enabled || !hasPrompt))
      ctx.addIssue({
        code: "custom",
        message: "Resolve this prompt before enabling the automation.",
      });
    if (
      rule.matchPolicy &&
      (manual ||
        (hasPrompt && !needsCheck && !rule.promptSteps?.includes("match")))
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Exclusive and non-exclusive matches require an automatic condition.",
      });
    if (rule.format && !canWrite)
      ctx.addIssue({
        code: "custom",
        message: "Enter a writing prompt for the selected result format.",
      });
    for (const action of rule.actions) {
      const problem =
        action.transform &&
        scopeProblem(source, action.transform, !!stepConversation(action));
      if (problem) ctx.addIssue({ code: "custom", message: problem });
      const output = action.transform ? action.transform.format : rule.format;
      const required = requiredOutput(action);
      if (required && output !== required)
        ctx.addIssue({
          code: "custom",
          message: output
            ? "These actions need different information. Give one action its own instructions."
            : "Describe what to extract or create for this action.",
        });
      if (
        listensFor(rule, "tasks.analysis") &&
        (output === "task" || rule.format === "task")
      )
        ctx.addIssue({
          code: "custom",
          message: "A task analysis cannot request itself.",
        });
    }
    const outputFields = promptFields(rule.actions.filter((a) => !a.transform));
    if (outputFields.length && !canWrite)
      ctx.addIssue({
        code: "custom",
        message: "Describe what to generate for the AI fields.",
      });
    for (const [index, action] of rule.actions.entries()) {
      const message =
        (action.runLate && !timerTrigger(rule.trigger)
          ? "Only a timer action can run after the delivery window."
          : undefined) ??
        (!index && action.requirePrevious
          ? "The first action has no previous action."
          : undefined) ??
        resultReferenceIssue(action, index) ??
        actionProblem(action, triggerDomain(rule.trigger), manual);
      if (message) ctx.addIssue({ code: "custom", message });
    }
  });
export type Workflow = z.infer<typeof workflowSchema>;
export function canonicalBinding(rule: Workflow): Workflow {
  return hotkeyTrigger(rule.trigger) && rule.command
    ? { ...rule, command: canonicalHotkey(rule.command) }
    : rule;
}
export function automaticRule(r: Workflow) {
  return r.enabled && !manualTrigger(r.trigger);
}
export type RuleEvent = ContactProperties & {
  id: string;
  title: string;
  text: string;
  sender?: string;
  email?: string;
  account?: string;
  network?: string;
  start?: string;
  end?: string;
  estimatedSeconds?: number;
  timing?: string;
  threadId?: string;
  labels?: string[];
  direction?: string;
  thread?: string;
  mailStage?: string;
  continuingRules?: string[];
  contextTime?: number;
  timerId?: string;
  scheduledAt?: number;
  alarmId?: string;
  completedAt?: number;
  chatId?: string;
  conversationId?: string;
  messageId?: string;
  calendarKey?: string;
  connectionId?: string;
  calendarId?: string;
  etag?: string;
  revision?: string;
  ai?: Record<string, unknown>;
  prepared?: import("./structured-output").PreparedResult;
  eventId?: string;
  argument?: string;
  input?: string;
  selection?: string;
  sourceTitle?: string;
  sourceText?: string;
  timezone?: string;
  now?: string;
  requestId?: string;
  steps?: unknown[];
  itemId?: string;
  mailboxId?: string;
  time?: number;
};
export function matchesEvent(
  rule: Workflow,
  trigger: Trigger,
  item: RuleEvent,
  now = Date.now(),
  deferred?: TriggerFilter["field"],
) {
  return (
    rule.enabled &&
    listensFor(rule, trigger) &&
    (!rule.mailboxId || rule.mailboxId === item.mailboxId) &&
    (!timerTrigger(trigger) ||
      (!!item.timerId && rule.timerId === item.timerId)) &&
    testFilters(
      rule,
      trigger,
      item,
      deferred ? (field) => field === deferred : undefined,
      now,
    )
  );
}
export function matchesFilters(rule: Workflow, item: RuleEvent) {
  return testFilters(rule, rule.trigger, item);
}

export function couldMatchFilters(
  rule: Workflow,
  known: Partial<RuleEvent>,
  trigger = rule.trigger,
) {
  return testFilters(rule, trigger, known, (field) =>
    field === "any"
      ? !("title" in known && "text" in known)
      : !Object.hasOwn(known, field),
  );
}
export function expand(template: string | undefined, event: RuleEvent) {
  return (template ?? "")
    .replace(templatePattern, (_, key: string) =>
      fieldText(resolveField(key, event)),
    )
    .trim();
}
export function describeRule(
  rule: Workflow,
  timers?: { id: string; name: string }[],
) {
  const timer = timers?.find((t) => t.id === rule.timerId);
  return withCooldown(
    formatTriggerGroups(rule, "full", timer?.name),
    rule.cooldownMs,
  );
}

type TriggerDescription = Pick<
  Workflow,
  "trigger" | "orTriggers" | "filters" | "includePast" | "command" | "mailboxId"
>;
export function describeConditions(rule: TriggerDescription) {
  return formatTriggerGroups(rule, "conditions");
}

function formatTriggerGroups(
  rule: TriggerDescription,
  mode: "full" | "conditions",
  timer?: string,
) {
  const groups = visibleGroups(rule);
  function eventName(trigger: Trigger) {
    if (mode === "conditions")
      return groups.length > 1 ? triggers[trigger] : "";
    if (boundTrigger(trigger)) return rule.command ?? "";
    return eventTitle(trigger, !!rule.mailboxId) || triggers[trigger];
  }
  return groups
    .map(({ trigger, filters, includePast }) => {
      const name = [
        eventName(trigger),
        timer,
        includePast && "Including past deadlines",
      ]
        .filter(Boolean)
        .join(" · ");
      if (!filters.length) return name;
      const clause = [name, describeFilters(trigger, filters)]
        .filter(Boolean)
        .join(" · ");
      return groups.length > 1 ? `(${clause})` : clause;
    })
    .join(" OR ");
}

function describeFilters(trigger: Trigger, filters: Workflow["filters"]) {
  function describe(f: Workflow["filters"][number]) {
    return `${filterFieldLabel(trigger, f.field, filterFields[f.field])} ${operators[f.operator]} “${filterValueLabel(f.field, f.value)}”`;
  }
  return filters
    .map((f) => {
      const comparison = describe(f);
      return negated(f.join) ? `NOT ${comparison}` : comparison;
    })
    .join(" AND ");
}

function messageCommand(
  command: string,
  name: string,
  kind: ActionKind,
): Workflow {
  return {
    id: `command-${command}`,
    name,
    command: `/${command}`,
    enabled: true,
    trigger: "messages.command",
    filters: [],
    actions: [newAction(kind)],
  };
}
export const allDefaults: Workflow[] = [
  {
    id: "slash-assistant",
    name: "AI command",
    enabled: true,
    trigger: "all.slash",
    filters: [],
    actions: [newAction("general.chat")],
  },
  {
    id: "highlight-note",
    name: "Save to Notes",
    enabled: true,
    trigger: "all.highlight",
    filters: [],
    actions: [{ kind: "notes.create", title: "{title}", text: "{text}" }],
  },
  {
    id: "highlight-task",
    name: "Add to Tasks",
    enabled: true,
    trigger: "all.highlight",
    filters: [],
    actions: [{ kind: "tasks.create", title: "{text}", text: "{text}" }],
  },
];

export const commandDefaults: Workflow[] = [
  {
    ...messageCommand("add", "Save contact details", "contacts.save"),
    arguments: false,
    promptSteps: ["write"],
    format: "contacts",
    historyLimit: 100,
    prompt: commandPrompts["contacts.extract"],
    actions: [
      { kind: "contacts.save", fromPrompt: true, includeProfiles: true },
    ],
  },
  {
    ...messageCommand(
      "invite",
      "Prepare a meeting invitation",
      "calendars.invite",
    ),
    arguments: false,
    promptSteps: ["write"],
    format: "invitation",
    historyLimit: 50,
    prompt: commandPrompts["calendars.invite"],
    actions: [{ kind: "calendars.invite", fallback: emailRequest }],
  },
  {
    ...messageCommand("draft", "Draft a reply", "general.input"),
    prompt: replyPrompt,
    promptSteps: ["write"],
    historyLimit: 50,
  },
  messageCommand("later", "Schedule a message", "messages.later"),
];

export const saveWorkflows = z
  .object({
    revision: z.string().max(100),
    domain: domainSchema,
    enabled: z.boolean(),
    syncPaused: z.boolean().optional(),
    rules: z.array(workflowSchema).max(maxRules),
  })
  .superRefine((input, ctx) => {
    for (const rule of input.rules) {
      const conflict = activationConflict(rule, input.rules);
      if (conflict) {
        ctx.addIssue({ code: "custom", message: conflict });
        break;
      }
    }
    if (
      new Set(input.rules.map((r) => r.id)).size !== input.rules.length ||
      input.rules.some((r) => triggerDomain(r.trigger) !== input.domain)
    )
      ctx.addIssue({
        code: "custom",
        message: "Automations must belong to this tab and have distinct IDs.",
      });
  });
