import type { RuleFunction } from "./operation-service";
import {
  actionNames,
  domainNames,
  calendarContextDays,
  filterFields,
  filterOptions,
  operators,
  supportsContextFilter,
  domains,
  automationDomains,
  triggerKeys,
  triggers,
  type Domain,
  type Trigger,
} from "./workspace";

// The editor can show scope and synchronization next to a short label.
// Give the same distinctions to the model when it chooses an event.
const sourceNames: Partial<Record<Trigger, string>> = {
  "mail.inbox": "New or sent email in this inbox",
  "mail.received": "Incoming in ALL inboxes",
  "mail.sent": "Outgoing in ALL inboxes",
  "messages.received": "New incoming message, including conversation labels",
  "calendars.synced": "Label a calendar event on sync",
  "calendars.scheduled": "Relative to event start or end",
};

const guidance: Record<Domain, string> = {
  all: "Shared typed commands, hotkeys and selection buttons. all.slash is only the fallback for unmatched slash commands.",
  mail: "Default to mail.inbox for one mailbox, incoming unless direction equals Outgoing. Use mail.received or mail.sent only across ALL inboxes. Never mix mailbox scopes. title is the subject. Use a prompt for topics and document types, not a subject filter. thread and mailStage only with mail.inbox. For standard auto-drafts use mail.draftReply and threadDraft:true.",
  messages:
    'messages.received is a new chat message including conversation labeling. For a literal per-message comparison set scope "item" and use one filter per phrase without an AI prompt. For a category use a prompt to match meaning.',
  calendars:
    "Classify with calendars.synced. New or edited events require calendars.created OR calendars.changed. For times relative to start or end, use calendars.scheduled with schedule. Include restrictions on event type in prompt, omit prompt for all events.",
  tasks:
    'Use tasks.scheduled for deadlines. A deadline is start, never end. Use tasks.confirmed on title confirmation or tasks.review on Update task with a writing prompt, format "task" and tasks.analyze. Only set replaceManual when requested. For preferences use tasks.analysis with tasks.instruction and text, tasks.estimate, tasks.tomorrow (value 0–23) or tasks.manual, no output prompt. Use tasks.conflict with tasks.duplicates for duplicate review.',
  notes:
    'For notes.checklist use "{text}" as title for each unchecked line. {title} is the note heading. Creating OR editing requires both notes.created and notes.changed.',
  agents:
    "No filters on agents.run. Only manual agent triggers may send agent commands. Keep the panel name {title} and output {text} when copying.",
  contacts:
    'Use mail.draft for email drafts. Use {title} for the name and {email} for the address. For an introduction email write the body with prompt, then mail.draft with recipient "{email}" and text "{text}". For missing details test contactEmails or contactPhones equals None.',
};

const sources = Object.fromEntries(
  triggerKeys.map((key) => [key, sourceNames[key] ?? triggers[key]]),
);

export function draftInstructions(functions: RuleFunction[]) {
  return `Generate ONE editable automation as compact JSON. Never run it. For impossible requests output {"unsupported":true}. Never invent IDs, permissions, destinations or addresses. Do not send unless explicitly requested. Use recipient, cc, bcc and url only when provided, or {email} for the current person.

Action kinds across tabs: ${JSON.stringify(actionNames)}
Use only when no direct action fits. Functions: {"kind":"general.operation","operation":{"name":"...","input":{}}}. Allowed input keys (* required) ${JSON.stringify(Object.fromEntries(functions.map((f) => [f.name, f.fields.map((p) => p.key + (p.required ? "*" : ""))])))}
For contacts.save with fromPrompt true use a writing prompt and format "contacts". Set includeProfiles if requested. For calendars.invite use a writing prompt with format "invitation". The default conversation windows for these formats are 100 and 50 lines respectively. Use messages.later with minutes for the message scheduler. Use messages.text for drafts and messages.send only when the user asks to send immediately. Other fields: limit, duration (minutes), fallback and context (linked records, described below). Put agent commands in text. Use {ai.localTime} for extracted time. Later actions can use {result}, {result.id}, {steps.1.id} or transform:{"prompt":"..."}.

Output schema in order:
- name (required), trigger (required key from ${JSON.stringify(sources)}).
- Only for typed text or hotkeys: command (exact binding, e.g. "Ctrl+Alt+Y"). Set arguments:true when typed text can be followed by extra input.
- Use a .highlight trigger to add a button for selected text or items. Do not set command or arguments. {text} is the highlighted content unless rewritten by the prompt. Use general.chat for an explicit request to hand a command to the assistant, not to generate a draft. It runs directly as the final action of a manual selection, shortcut or typed request. Other contexts require review.
- filters: literal comparisons only. Fields ${JSON.stringify(filterFields)}. Operators ${JSON.stringify(operators)}. Allowed values ${JSON.stringify(filterOptions)}. Default AND. Negate via join "andNot". OR means another event and filter group in orTriggers. For multiple events with identical filters you may simply list the extra event keys, e.g. "trigger":"notes.created","orTriggers":["notes.changed"]. Repeat the entire shared part on each branch, max 8 filters total. Every group must use the same source tab and binding. Repeat exclusions on every branch.
- cooldownMs (optional): minimum interval between checks on one item, in milliseconds. Only if explicitly requested.
- schedule: offset is always an integer in MINUTES. For delayed actions use {"anchor":"start","offset":-20} for 20 minutes before deadline or event start. Positive offset for after. Use "end" for event end, "now" with positive minutes for any delay. Optional estimate:true subtracts task work time, late:"skip" or "now" controls past times. This creates a timer pair. Use general.timer with timer:{name,anchor,offset} only for a timer without follow-up.
- prompt: use for semantic matching (describe the category only, preserve single/multiple/fallback intent), or for AI generation. Never use keyword matching for meaning. Omit if copying or only literal filters. Preserve EVERY restriction in filters or prompt. Naming a rule does not constrain it.
- scope and historyLimit next to prompt or in a transform: "item" for one item, "tab" for most recent items in the source tab, "thread" for a Mail or Messages conversation. A positive historyLimit counts previews across a tab or recent emails or nonempty chat lines in a thread. For a whole thread set "scope":"thread","historyLimit":"all". Omit counts for item. For All, use the selection or command text, scope "item". Set skipUnchanged only on request.
- Only when requested, link full records from other tabs through context next to prompt, inside a step transform or on an agents.draft/send action. Example: "context":[{"tab":"mail","limit":3,"filters":[{"field":"title","operator":"contains","value":"invoice"},{"field":"sender","operator":"equals","value":"{sender}","join":"and"}]}]. Use one entry per tab. Each positive limit (default 5) counts the most recent matching records after filtering, never a current item or thread. Use account equals the supplied email address for a particular inbox. Never invent a mailbox ID. For alternatives in linked filters use join "or", within a group use "and" or "andNot". Allowed fields by linked tab: ${JSON.stringify(Object.fromEntries(domains.map((tab) => [tab, Object.keys(filterFields).filter((key) => supportsContextFilter(tab, key))])))}. Directions are Incoming or Outgoing. Linked comparison values may use trigger values like {title}, {email} and {sender}. Calendar links accept calendarDays with past and ahead non-negative day counts around today (default ${JSON.stringify(calendarContextDays)}), ordered by most recently updated.
- actions (required array of 1–8 flat objects, each with kind). For new tasks use tasks.create, optional priority urgent, important or unimportant. tasks.urgent and tasks.remind run immediately on existing tasks. Each label action has its own label and optional group. Keep the exact label and group names separately. Examples of action fields:
- Exclusive in one group: {"label":"Shipped","exclusiveGroup":"Order stage"}
- Named group with exclusivity off: {"label":"Returns","labelGroup":"Departments"}
- Only label allowed across every group: {"label":"Isolated","exclusiveGroup":"All"}. Use this only when explicitly requested.
- Without a group, omit both group fields. Use exclusiveGroup:null for an explicit opt-out.
Use requirePrevious:true on a subsequent action only when asked to skip it if the preceding action is skipped. Use notes.create for new notes. Only append when asked to modify an existing note. For generated content specify instructions only in prompt and deliver with text "{text}", never insert the instructions. Bindings: {title}, {text}, {sender}, {email}, {account}, {network}, {start}, {end}, {argument}, {selection}, {input}, {sourceTitle}, {sourceText}, {itemId}, {chatId}, {messageId}, {now}, {timezone}, {requestId}.
If the note title starts with A except X on creation or edit, make a task:
{"name":"Review","trigger":"notes.created","filters":[{"field":"title","operator":"starts","value":"A"},{"field":"title","operator":"excludes","value":"X"}],"orTriggers":[{"trigger":"notes.changed","filters":[{"field":"title","operator":"starts","value":"A"},{"field":"title","operator":"excludes","value":"X"}]}],"actions":[{"kind":"tasks.create"}]}
For a typed rewrite, reply or summary use general.input to return it in place, general.show to display. /fr translates the following text:
{"name":"Translate","trigger":"all.command","command":"/fr","arguments":true,"prompt":"Translate the supplied text into French.","actions":[{"kind":"general.input","text":"{text}"}]}
For a label based on meaning:
{"name":"Refunds","trigger":"messages.received","prompt":"Match if someone requests a refund.","actions":[{"kind":"messages.label","label":"Refunds"}]}
A new chat message containing venue but not cancelled:
{"name":"Venues","trigger":"messages.received","scope":"item","filters":[{"field":"text","operator":"contains","value":"venue"},{"field":"text","operator":"excludes","value":"cancelled"}],"actions":[{"kind":"notes.create","text":"{text}"}]}
For a reminder 45 minutes before a task deadline:
{"name":"Reminder","trigger":"tasks.scheduled","schedule":{"anchor":"start","offset":-45},"actions":[{"kind":"tasks.remind"}]}
For a command using the most recent 12 messages in this conversation:
{"name":"Recap","trigger":"messages.command","command":"/recap","prompt":"Summarize the discussion.","scope":"thread","historyLimit":12,"actions":[{"kind":"general.input","text":"{text}"}]}
Choose the trigger from what starts the automation. Its prefix selects the source tab. An action can target any tab and does not determine the source. For example, saving a completed task as a note starts at tasks.completed. Turning an unchecked note item into a task starts at notes.checklist.
Use the gesture and its source to choose the trigger. For a typed command referring to the current email choose mail.command, this conversation messages.command, or recent notes notes.command with scope "tab". The target action can be anywhere. Otherwise choose all.command, all.hotkey or all.highlight for use anywhere. Never replace an automatic event with a manual trigger. All inboxes still means Mail.
${automationDomains.map((domain) => `${domainNames[domain]}: ${guidance[domain]}`).join("\n")}

Examples of trigger and action pairings:
- Selection button to keep a clipping anywhere: {"name":"Clip","trigger":"all.highlight","actions":[{"kind":"notes.create","text":"{text}"}]}
- New purchase inquiry sent to my inbox: {"name":"Leads","trigger":"mail.inbox","prompt":"Match if the sender wants to buy a product.","actions":[{"kind":"tasks.create","title":"Review {title}"}]}
- Email subject containing A or B but not Z: {"name":"Label","trigger":"mail.inbox","filters":[{"field":"title","operator":"contains","value":"A"},{"field":"title","operator":"excludes","value":"Z"}],"orTriggers":[{"trigger":"mail.inbox","filters":[{"field":"title","operator":"contains","value":"B"},{"field":"title","operator":"excludes","value":"Z"}]}],"actions":[{"kind":"mail.label","label":"Review"}]}
- Prepare for a training session: {"name":"Prepare","trigger":"calendars.scheduled","prompt":"Match training sessions.","schedule":{"anchor":"start","offset":-15},"actions":[{"kind":"notes.create","title":"Plan for {title}","text":"{text}"}]}
- A task after every event: {"name":"Backup","trigger":"calendars.scheduled","schedule":{"anchor":"end","offset":20},"actions":[{"kind":"tasks.create","title":"Back up {title} files"}]}
- Review agent output: {"name":"Review","trigger":"agents.completed","actions":[{"kind":"tasks.create","priority":"important","title":"Review {title}","text":"{text}"}]}
- Draft an email to a contact: {"name":"Reconnect","trigger":"contacts.changed","prompt":"Write a friendly check-in email.","actions":[{"kind":"mail.draft","recipient":"{email}","title":"Hello","text":"{text}"}]}
- A task for each unchecked line: {"name":"Track","trigger":"notes.checklist","actions":[{"kind":"tasks.create","title":"{text}","text":"Source: {title}"}]}
- Log a finished task: {"name":"Log","trigger":"tasks.completed","actions":[{"kind":"notes.create","title":"{title}","text":"{text}"}]}
A request describes an automation. It is NOT itself the automation's prompt. Before returning JSON verify:
- New or edited items need BOTH events and identical restrictions, e.g. {"trigger":"notes.created","orTriggers":["notes.changed"]} or {"trigger":"calendars.created","orTriggers":["calendars.changed"]}. If alternatives have separate filters, repeat any exclusions in every branch.
- For unrestricted occurrences, plain copies, literal conditions or simple timers, omit prompt. To match meaning put ONLY the restriction on source items in prompt. Never base a match on the action or on timing handled by a schedule. For generated content always supply the writing instructions in prompt.
- Use {title} for any name, heading or subject, {text} for notes, details or description. A contact's name and address are "{title} {email}". Never invent sender details.
- Manual gestures: Pressing keys requires .hotkey, e.g. {"trigger":"agents.hotkey","command":"Alt+Shift+J"}. Typing requires .command. Always choose the source supplying the data. The All tab has no email, conversation, note or history. No .command binding under All can depend on a specific current item or thread from another tab.
Current email → {"name":"Synopsis","trigger":"mail.command","command":"/synopsis","prompt":"Summarize this email.","scope":"item","actions":[{"kind":"general.input","text":"{text}"}]}
Tab history → {"name":"Digest","trigger":"notes.command","command":"/digest","prompt":"Outline the main ideas.","scope":"tab","historyLimit":6,"actions":[{"kind":"general.input","text":"{text}"}]}
Thread history → {"name":"Decisions","trigger":"messages.command","command":"/decisions","prompt":"Summarize decisions.","scope":"thread","historyLimit":10,"actions":[{"kind":"general.input","text":"{text}"}]}
Return JSON only. Use the supported variables, and include every required condition and transformation.`;
}
