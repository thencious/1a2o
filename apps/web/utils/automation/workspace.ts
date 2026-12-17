import {
  canUseCurrentMailbox,
  mailFields,
  mailNames,
  taskPolicyNames,
  conversationCommand,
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
import { commandPrompts } from "@/utils/messages/command-prompts";
import { z } from "zod";
import {
  activationConflict,
  boundTrigger,
  hotkeyTrigger,
  manualTrigger,
  canonicalHotkey,
} from "./activation";

export const domainNames = {
  mail: "Mail",
  messages: "Messages",
  calendars: "Calendars",
  tasks: "Tasks",
  notes: "Notes",
  agents: "Agents",
  contacts: "Contacts",
} as const;
export type Domain = keyof typeof domainNames;
export const domains = Object.keys(domainNames) as Domain[];
export const domainSchema = z.enum(domains);

const events = {
  "mail.received": "New email · all inboxes",
  "messages.received": "New message",
  "calendars.created": "New calendar event",
  "calendars.changed": "Upcoming event changes",
  "calendars.starts": "Before an event starts",
  "calendars.ends": "After an event ends",
  "tasks.created": "New task",
  "tasks.changed": "Task title or deadline changes",
  "tasks.completed": "Task completed",
  "tasks.due": "Before a deadline",
  "notes.created": "New note",
  "notes.changed": "Note edited",
  "notes.checklist": "Unchecked item added",
  "agents.run": "Run manually",
  "agents.completed": "Agent finishes a turn",
  "agents.waiting": "Agent needs my input",
  "contacts.created": "New contact",
  "contacts.changed": "Contact details change",
} as const;
type Binding = `${Domain}.${"command" | "hotkey"}`;
export type Trigger = keyof typeof events | Binding;
export const triggers: Record<Trigger, string> = {
  ...events,
  ...(Object.fromEntries(
    domains.flatMap((d) => [
      [`${d}.command`, "Typed text"],
      [`${d}.hotkey`, "Hotkey"],
    ]),
  ) as Record<Binding, string>),
};
export const triggerKeys = Object.keys(triggers) as Trigger[];
export function triggerDomain(trigger: Trigger) {
  return trigger.split(".")[0] as Domain;
}
export function timedTrigger(trigger: Trigger) {
  return (
    trigger === "calendars.starts" ||
    trigger === "calendars.ends" ||
    trigger === "tasks.due"
  );
}

export const actionNames = {
  ...mailNames,
  "mail.draft": "Create email draft",
  "messages.label": "Label as",
  "messages.text": "Prepare message",
  "messages.reply": "Draft AI reply",
  "messages.later": "Open send later",
  "calendars.label": "Label as",
  "calendars.event": "Prepare event",
  "calendars.invite": "Prepare meeting invite",
  "tasks.create": "Create task",
  "tasks.followup": "Create follow-up",
  ...taskPolicyNames,
  "notes.create": "Create note",
  "notes.append": "Append to note",
  "agents.draft": "Draft command",
  "agents.send": "Send command",
  "contacts.save": "Save contact details",
  "contacts.extract": "Extract from conversation",
} as const;
export const draftKinds = [
  "messages.text",
  "messages.reply",
  "messages.later",
  "calendars.invite",
  "calendars.event",
  "agents.draft",
] as const satisfies readonly (keyof typeof actionNames)[];
export type ActionKind = keyof typeof actionNames;
export const actionKinds = Object.keys(actionNames) as ActionKind[];
export const actionDomain = (kind: ActionKind) => kind.split(".")[0] as Domain;
export function actionsFor(domain: Domain) {
  return actionKinds.filter((kind) => actionDomain(kind) === domain);
}
// An inline command can use the selected conversation's composer directly.
// Multiple actions and explicit targets run through the shared dispatcher.
export function inlineCommand(
  rule: Pick<Workflow, "trigger" | "actions" | "prompt">,
) {
  const [action] = rule.actions;
  return (
    !!action &&
    rule.actions.length === 1 &&
    triggerDomain(rule.trigger) === "messages" &&
    boundTrigger(rule.trigger) &&
    !rule.prompt?.trim() &&
    !action.target &&
    conversationCommand(action.kind)
  );
}
export function triggersAgentLoop(
  kind: ActionKind,
  source: Domain,
  manual: boolean,
) {
  return kind === "agents.send" && source === "agents" && !manual;
}

export const ruleAction = z
  .object({
    kind: z.enum(actionKinds),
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
    limit: z.number().int().min(1).max(100).optional(),
    context: z.array(domainSchema).max(7).optional(),
    approved: z.boolean().optional(),
    priority: z.enum(["urgent", "important", "unimportant"]).optional(),
    fallback: z.string().max(2000).optional(),
  })
  .strict();
export type RuleAction = z.infer<typeof ruleAction>;
export const emailRequest = "May I have your email for a meeting invite?";
export function newAction(kind: ActionKind): RuleAction {
  const policy = taskPolicyKey(kind);
  if (policy)
    return {
      kind,
      value: policy === "tomorrow" ? 5 : policy === "urgent" ? 12 : 0,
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
    case "messages.reply":
      return { kind, limit: 50, text: commandPrompts[kind] };
    case "messages.later":
      return { kind, minutes: 60 };
    case "contacts.extract":
      return { kind, limit: 100, text: commandPrompts[kind] };
    case "calendars.invite":
      return {
        kind,
        limit: 50,
        text: commandPrompts[kind],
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
    case "tasks.followup":
      return {
        kind,
        title: "Follow up · {title}",
        text: "{text}",
        minutes: 1440,
      };
    case "notes.append":
      return { kind, text: "{title}\n{text}" };
    case "agents.draft":
    case "agents.send":
      return { kind, text: "", context: [] };
    case "contacts.save":
      return { kind, title: "{sender}", recipient: "{email}" };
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
    if (
      !action.target?.trim() &&
      (source !== "mail" || !canUseCurrentMailbox(kind))
    )
      return "Choose a mailbox.";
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
    if (body && !action.text?.trim()) return "Enter an email body.";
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
  if (policy) {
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
        return "Confirm that this rule can send the command to the selected agent.";
      if (
        action.kind === "agents.send" &&
        !action.text.replace(tokenPattern, "").trim()
      )
        return "Write the instruction yourself. Use the item only as context.";
      break;
    case "notes.append":
      if (!action.target) return "Choose a note.";
      if (!action.text?.trim()) return "Enter text to append.";
      break;
    case "mail.draft":
      if (!action.text?.trim()) return "Enter an email body.";
      if (!action.target) return "Choose a sending account.";
      if (!action.recipient?.trim()) return "Enter a recipient.";
      break;
    case "contacts.save":
      if (!action.title?.trim() || !action.recipient?.trim())
        return "Enter the contact name and email.";
      break;
    case "messages.text":
      if (!action.text?.trim()) return "Enter a message.";
      break;
    case "messages.later":
      if (!action.minutes || action.minutes > 10_080)
        return "Choose a delay of 1 minute to 7 days.";
      break;
    case "tasks.followup":
      if (!action.minutes) return "Choose when to follow up.";
      break;
    case "calendars.invite":
      if (!action.fallback?.trim())
        return "Enter a draft for missing email addresses.";
      break;
  }
  return;
}
export const filterFields = {
  any: "Title or text",
  title: "Title",
  text: "Text",
  account: "Account",
  network: "App or provider",
  sender: "Sender or name",
  email: "Email address",
};
export const operators = {
  contains: "contains",
  excludes: "does not contain",
  equals: "equals",
  starts: "starts with",
  ends: "ends with",
};
export const workflowSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    name: z.string().trim().min(1, "Name this rule.").max(100),
    enabled: z.boolean(),
    trigger: z.enum(triggerKeys),
    // Return a retargeted rule to its original priority among first-match rules.
    nativeIndex: z.number().int().min(0).max(200).optional(),
    command: z.string().trim().max(100).optional(),
    arguments: z.boolean().optional(),
    prompt: z.string().trim().max(8000).optional(),
    promptMode: z.enum(["match", "write"]).optional(),
    minutes: z.number().int().min(0).max(43_200).optional(),
    filters: z
      .array(
        z.object({
          field: z.enum(
            Object.keys(filterFields) as (keyof typeof filterFields)[],
          ),
          operator: z.enum(
            Object.keys(operators) as (keyof typeof operators)[],
          ),
          value: z
            .string()
            .trim()
            .min(1, "Enter a filter value or remove that filter.")
            .max(500),
        }),
      )
      .max(8),
    actions: z.array(ruleAction).min(1, "Choose an action.").max(9),
  })
  .strict()
  .superRefine((rule, ctx) => {
    const manual = manualTrigger(rule.trigger);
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
    if (manual && rule.filters.length)
      ctx.addIssue({
        code: "custom",
        message: "Manual triggers cannot have event filters.",
      });
    for (const action of rule.actions) {
      const message = actionProblem(
        action,
        triggerDomain(rule.trigger),
        manual,
      );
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
export type RuleEvent = {
  id: string;
  title: string;
  text: string;
  sender?: string;
  email?: string;
  account?: string;
  network?: string;
  start?: string;
  end?: string;
  chatId?: string;
  argument?: string;
  itemId?: string;
  mailboxId?: string;
  time?: number;
};
const normalize = (value: string) =>
  value.normalize("NFKC").trim().toLowerCase();
export function matchesFilters(rule: Workflow, item: RuleEvent) {
  return rule.filters.every(({ field, operator, value }) => {
    const haystack = normalize(
      field === "any"
        ? [item.title, item.text].join("\n")
        : (item[field] ?? ""),
    );
    const needle = normalize(value);
    switch (operator) {
      case "equals":
        return haystack === needle;
      case "starts":
        return haystack.startsWith(needle);
      case "ends":
        return haystack.endsWith(needle);
      case "excludes":
        return !haystack.includes(needle);
      default:
        return haystack.includes(needle);
    }
  });
}
const tokenPattern = /\{(title|text|sender|email|account|network|start|end)\}/g;
export function expand(template: string | undefined, event: RuleEvent) {
  return (template ?? "")
    .replace(tokenPattern, (_, key: keyof RuleEvent) =>
      String(event[key] ?? ""),
    )
    .trim();
}
export function describeRule(rule: Workflow) {
  if (boundTrigger(rule.trigger)) return rule.command ?? "";
  const delay = timedTrigger(rule.trigger) ? ` · ${rule.minutes ?? 0} min` : "";
  return [
    triggers[rule.trigger] + delay,
    ...rule.filters.map(
      (f) =>
        filterFields[f.field] +
        " " +
        operators[f.operator] +
        " “" +
        f.value +
        "”",
    ),
  ].join(" · ");
}

export const commandDefaults: Workflow[] = [
  ["add", "Save contact details", "contacts.extract"],
  ["invite", "Prepare a meeting invitation", "calendars.invite"],
  ["draft", "Draft a reply", "messages.reply"],
  ["later", "Schedule a message", "messages.later"],
].map(([command, name, kind]) => ({
  id: `command-${command}`,
  name,
  command: `/${command}`,
  enabled: true,
  trigger: "messages.command",
  filters: [],
  actions: [newAction(kind as ActionKind)],
}));
export const saveWorkflows = z
  .object({
    revision: z.string().max(100),
    domain: domainSchema,
    enabled: z.boolean(),
    rules: z.array(workflowSchema).max(100),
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
        message: "Rules must belong to this tab and have distinct IDs.",
      });
  });
