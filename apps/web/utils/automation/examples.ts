import { timerPair, type Schedule } from "./timers";
import { replyPrompt } from "@/utils/messages/command-prompts";
import {
  type Domain,
  type RuleAction,
  type Workflow,
  newAction,
  triggerKeys,
  triggerDomain,
} from "./workspace";

export const ruleRequests: Record<Domain, string> = {
  all: "When I click a highlight button, save the selection as a note.",
  mail: "When this inbox receives an invoice, create a task to review it.",
  messages: "When someone asks for a quote, label the conversation Sales.",
  calendars: "Create an agenda note 30 minutes before each client meeting.",
  tasks: "When I finish a task, save a note with its title and details.",
  notes: "Turn each new unchecked list item into a task.",
  agents: "Create an urgent task when an agent needs my input.",
  contacts: "When I add a contact, draft a short introduction email.",
};

export type RuleTemplate = Pick<
  Workflow,
  | "name"
  | "trigger"
  | "orTriggers"
  | "includePast"
  | "command"
  | "actions"
  | "prompt"
  | "historyLimit"
  | "scope"
  | "context"
  | "skipUnchanged"
  | "arguments"
  | "format"
> & {
  filters?: Workflow["filters"];
  schedule?: Schedule;
};

export const examples: Record<Domain, RuleTemplate[]> = {
  all: [
    {
      name: "Save selection as a note",
      trigger: "all.highlight",
      actions: [{ kind: "notes.create", title: "{title}", text: "{text}" }],
    },
    {
      name: "Turn a selection into a task",
      trigger: "all.highlight",
      actions: [{ kind: "tasks.create", title: "{text}", text: "{text}" }],
    },
    {
      name: "Summarize a selection",
      trigger: "all.highlight",
      prompt:
        "Summarize the highlighted text in three short bullets. Keep names and dates.",
      actions: [{ kind: "general.show", text: "{text}" }],
    },
    {
      name: "Turn a phrase into a task",
      trigger: "all.command",
      command: "/task",
      arguments: true,
      actions: [{ kind: "tasks.create", title: "{argument}", text: "{title}" }],
    },
  ],
  mail: [
    {
      name: "Track invoices",
      trigger: "mail.received",
      filters: [{ field: "any", operator: "contains", value: "invoice" }],
      actions: [
        {
          ...newAction("tasks.create"),
          title: "Review {title}",
          text: "{sender} · {email}\n{text}",
        },
      ],
    },
    {
      name: "Save client briefs",
      trigger: "mail.received",
      filters: [{ field: "any", operator: "contains", value: "brief" }],
      actions: [newAction("notes.create")],
    },
  ],
  messages: [
    {
      name: "Follow up on requests",
      trigger: "messages.received",
      filters: [{ field: "any", operator: "contains", value: "can you" }],
      actions: [
        {
          ...newAction("tasks.create"),
          title: "Follow up · {title}",
          minutes: 1440,
        },
      ],
    },
    {
      name: "Save project updates",
      trigger: "messages.received",
      filters: [
        { field: "any", operator: "contains", value: "project update" },
      ],
      actions: [newAction("notes.create")],
    },
    {
      name: "Draft replies to scheduling questions",
      trigger: "messages.received",
      filters: [{ field: "any", operator: "contains", value: "available" }],
      prompt: replyPrompt,
      historyLimit: 50,
      actions: [newAction("messages.text")],
    },
  ],
  calendars: [
    {
      name: "Prepare a meeting agenda",
      trigger: "calendars.scheduled",
      schedule: { anchor: "start", offset: -30, late: "skip" },
      actions: [
        {
          kind: "notes.create",
          title: "Agenda · {title}",
          text: "{start}\n{text}\n\n## Decisions\n\n## Next steps",
        },
      ],
    },
    {
      name: "Follow up after a meeting",
      trigger: "calendars.scheduled",
      schedule: { anchor: "end", offset: 5 },
      actions: [
        {
          ...newAction("tasks.create"),
          title: "Follow up · {title}",
          minutes: 1440,
        },
      ],
    },
    {
      name: "Review rescheduled interviews",
      trigger: "calendars.changed",
      filters: [{ field: "any", operator: "contains", value: "interview" }],
      actions: [
        {
          kind: "tasks.create",
          title: "Check new time · {title}",
          text: "{start} – {end}",
        },
      ],
    },
  ],
  tasks: [
    {
      name: "Record completed work",
      trigger: "tasks.completed",
      actions: [{ kind: "notes.append", text: "- [x] {title}" }],
    },
    {
      name: "Plan a work block",
      trigger: "tasks.created",
      filters: [{ field: "any", operator: "contains", value: "focus" }],
      actions: [newAction("calendars.event")],
    },
    {
      name: "Prepare a deadline briefing",
      trigger: "tasks.scheduled",
      schedule: { anchor: "start", offset: -60 },
      actions: [
        {
          kind: "agents.draft",
          text: "Identify remaining work and blockers.",
          context: ["tasks"],
        },
      ],
    },
  ],
  notes: [
    {
      name: "Turn action items into tasks",
      trigger: "notes.checklist",
      actions: [
        { kind: "tasks.create", title: "{text}", text: "From {title}" },
      ],
    },
    {
      name: "Prepare a project brief",
      trigger: "notes.created",
      filters: [{ field: "any", operator: "contains", value: "#project" }],
      actions: [
        {
          kind: "agents.draft",
          text: "Summarize the project and propose milestones.",
          context: ["notes"],
        },
      ],
    },
    {
      name: "Collect daily notes",
      trigger: "notes.created",
      filters: [{ field: "any", operator: "contains", value: "#daily" }],
      actions: [newAction("notes.append")],
    },
  ],
  agents: [
    {
      name: "Prepare my daily briefing",
      trigger: "agents.run",
      actions: [
        {
          kind: "agents.draft",
          text: "Prepare a short briefing on my upcoming meetings and outstanding tasks.",
          context: ["tasks", "calendars"],
        },
      ],
    },
    {
      name: "Review completed work",
      trigger: "agents.completed",
      actions: [
        { kind: "tasks.create", title: "Review · {title}", text: "{text}" },
      ],
    },
    {
      name: "Track requests for input",
      trigger: "agents.waiting",
      actions: [
        {
          kind: "tasks.create",
          title: "Answer · {title}",
          text: "{text}",
          priority: "urgent",
        },
      ],
    },
    {
      name: "Keep a handoff log",
      trigger: "agents.completed",
      actions: [newAction("notes.append")],
    },
  ],
  contacts: [
    {
      name: "Follow up with new connections",
      trigger: "contacts.created",
      actions: [
        {
          ...newAction("tasks.create"),
          title: "Follow up · {title}",
          minutes: 1440,
        },
      ],
    },
    {
      name: "Draft an introduction",
      trigger: "contacts.created",
      actions: [
        {
          kind: "mail.draft",
          title: "Good to connect",
          text: "Hi {title},",
          recipient: "{email}",
        },
      ],
    },
    {
      name: "Log updated client details",
      trigger: "contacts.changed",
      actions: [
        { kind: "notes.create", title: "{title}", text: "{network}\n{text}" },
      ],
    },
  ],
};

const initial: Record<Domain, RuleAction["kind"]> = {
  all: "general.show",
  mail: "mail.draft",
  messages: "messages.text",
  calendars: "calendars.event",
  tasks: "tasks.create",
  notes: "notes.create",
  agents: "agents.draft",
  contacts: "contacts.save",
};
export const blankAction = (domain: Domain) => newAction(initial[domain]);
export function blankWorkflow(
  domain: Domain,
  template?: RuleTemplate,
): Workflow & { setup?: Workflow } {
  const rule: Workflow = {
    id: crypto.randomUUID(),
    name: template?.name ?? "",
    enabled: true,
    trigger:
      template?.trigger ??
      (domain === "all" ? "all.highlight" : undefined) ??
      triggerKeys.find((t) => triggerDomain(t) === domain)!,
    ...(template?.orTriggers?.length && {
      orTriggers: structuredClone(template.orTriggers),
    }),
    ...(template?.includePast && { includePast: true }),
    ...(template?.command && {
      command: template.command,
      arguments: template.arguments,
    }),
    ...(template?.prompt && {
      prompt: template.prompt,
      historyLimit: template.historyLimit,
      scope: template.scope,
      context: template.context,
      skipUnchanged: template.skipUnchanged,
      format: template.format,
    }),
    actions: template
      ? structuredClone(template.actions)
      : [blankAction(domain)],
    filters: template?.filters ? structuredClone(template.filters) : [],
  };
  return template?.schedule ? withTimer(rule, template.schedule) : rule;
}

export function withTimer(rule: Workflow, schedule: Schedule) {
  const [setup, listener] = timerPair(rule, schedule, crypto.randomUUID());
  return { ...listener, setup };
}
