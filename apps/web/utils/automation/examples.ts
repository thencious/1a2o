import {
  type Domain,
  type RuleAction,
  type Workflow,
  type Trigger,
  newAction,
  triggerKeys,
  triggerDomain,
} from "./workspace";
type Example = {
  name: string;
  trigger: Trigger;
  actions: RuleAction[];
  match?: string;
  minutes?: number;
};

export const examples: Record<Domain, Example[]> = {
  mail: [
    {
      name: "Track invoices",
      trigger: "mail.received",
      match: "invoice",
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
      match: "brief",
      actions: [newAction("notes.create")],
    },
  ],
  messages: [
    {
      name: "Follow up on requests",
      trigger: "messages.received",
      match: "can you",
      actions: [newAction("tasks.followup")],
    },
    {
      name: "Save project updates",
      trigger: "messages.received",
      match: "project update",
      actions: [newAction("notes.create")],
    },
    {
      name: "Draft replies to scheduling questions",
      trigger: "messages.received",
      match: "available",
      actions: [newAction("messages.reply")],
    },
  ],
  calendars: [
    {
      name: "Prepare a meeting agenda",
      trigger: "calendars.starts",
      minutes: 30,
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
      trigger: "calendars.ends",
      minutes: 5,
      actions: [newAction("tasks.followup")],
    },
    {
      name: "Review rescheduled interviews",
      trigger: "calendars.changed",
      match: "interview",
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
      match: "focus",
      actions: [newAction("calendars.event")],
    },
    {
      name: "Prepare a deadline briefing",
      trigger: "tasks.due",
      minutes: 60,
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
      match: "#project",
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
      match: "#daily",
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
      actions: [newAction("tasks.followup")],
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
  mail: "mail.draft",
  messages: "messages.text",
  calendars: "calendars.event",
  tasks: "tasks.create",
  notes: "notes.create",
  agents: "agents.draft",
  contacts: "contacts.save",
};
export const blankAction = (domain: Domain) => newAction(initial[domain]);
export function blankWorkflow(domain: Domain, template?: Example): Workflow {
  return {
    id: crypto.randomUUID(),
    name: template?.name ?? "",
    enabled: true,
    trigger:
      template?.trigger ??
      triggerKeys.find((t) => triggerDomain(t) === domain)!,
    minutes: template?.minutes,
    actions: template?.actions ?? [blankAction(domain)],
    filters: template?.match
      ? [{ field: "any", operator: "contains", value: template.match }]
      : [],
  };
}
