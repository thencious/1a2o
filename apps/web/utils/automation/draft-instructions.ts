import { threadSource } from "./prompt-scope";
import type { RuleFunction } from "./operation-service";
import {
  actionNames,
  domainNames,
  calendarContextDays,
  filterFields,
  filterOptions,
  operators,
  supportsFilter,
  supportsContextFilter,
  domains,
  triggerDomain,
  triggerKeys,
  triggers,
  type Domain,
  type Trigger,
} from "./workspace";

// The editor can show scope and synchronization next to a short label.
// Give the same distinctions to the model when it chooses an event.
const sourceNames: Partial<Record<Trigger, string>> = {
  "mail.inbox": "New or sent email in this inbox (default)",
  "mail.received": "Incoming in ALL inboxes",
  "mail.sent": "Outgoing in ALL inboxes",
  "messages.received": "New incoming message, including conversation labels",
  "calendars.synced": "Label a calendar event on sync",
  "calendars.scheduled": "Relative to event start or end",
};

const guidance: Record<Domain, string> = {
  all: "Shared across tabs. Use all.highlight to act on selected text, all.command for typed text, all.hotkey for keyboard shortcuts and all.slash only for the fallback when a slash command has no specific match.",
  mail: `Identify the kind of mail by meaning across the whole message. Use a match prompt unless a literal comparison was requested. Default mailbox: THIS INBOX. Use mail.inbox (defaults incoming) with direction equals Outgoing for sent. Only for ALL inboxes use mail.received or mail.sent. Use one mailbox across every group. thread and mailStage only with mail.inbox. title means subject. Use mail.label with label:"Name". For the same event matching alternative words, split the alternatives into separate filter groups:
Label this inbox's subject containing A or B except Z
{"name":"Review","trigger":"mail.inbox","filters":[{"field":"title","operator":"contains","value":"A"},{"field":"title","operator":"excludes","value":"Z"}],"orTriggers":[{"trigger":"mail.inbox","filters":[{"field":"title","operator":"contains","value":"B"},{"field":"title","operator":"excludes","value":"Z"}]}],"actions":[{"kind":"mail.label","label":"Review"}]}
Check labels with labels or apply with mail.label including reply labels like FYI. Standard auto-draft: mail.draftReply with threadDraft true.
Whenever I send or receive an email in any account whose subject starts with R, save it as a note
{"name":"Log R","trigger":"mail.received","filters":[{"field":"title","operator":"starts","value":"R"}],"orTriggers":[{"trigger":"mail.sent","filters":[{"field":"title","operator":"starts","value":"R"}]}],"actions":[{"kind":"notes.create"}]}
Create a follow-up task whenever this mailbox gets a refund request
{"name":"Follow up","trigger":"mail.inbox","prompt":"Match only if this email asks for a refund.","actions":[{"kind":"tasks.create","title":"Investigate {title}"}]}
Use prompt for any request based on the type of document or topic. The subject may say nothing about the content.`,
  messages: `Use messages.received for new messages, including conversation labels. Use a prompt to match meaning:
{"name":"Refunds","trigger":"messages.received","prompt":"Match if someone requests a refund.","actions":[{"kind":"messages.label","label":"Refunds"}]}
For literal text use scope "item" and one filter per required or forbidden phrase. Keep AND by default. An exclusion is operator "excludes" alone. Never negate it twice. Example: save a note if a new message contains "venue" but not "cancelled".
{"name":"Venues","trigger":"messages.received","scope":"item","filters":[{"field":"text","operator":"contains","value":"venue"},{"field":"text","operator":"excludes","value":"cancelled"}],"actions":[{"kind":"notes.create","text":"{text}"}]}
Only for an explicit cooldown, set cooldownMs on the rule (one hour = 3600000). This never creates a timer.
A command that requests generated text is a writing instruction. Put the requested transformation in prompt without repeating the trigger or testing a condition.
A command summarizing the whole conversation uses the entire thread:
{"name":"Recap","trigger":"messages.command","command":"/recap","prompt":"Summarize the discussion.","scope":"thread","historyLimit":"all","actions":[{"kind":"general.input","text":"{text}"}]}`,
  calendars: `Classify with calendars.synced. When both a new event and edits qualify, use calendars.created plus an orTriggers entry for calendars.changed. Event descriptions use {text}. Use calendars.scheduled with schedule to act relative to start or end. Use prompt for every restriction on the type of event, before schedule. A schedule already handles timing and applies to all events by default.
Keep an outline 45 minutes before each training session
{"name":"Training outline","trigger":"calendars.scheduled","prompt":"Match if this event is a training session.","schedule":{"anchor":"start","offset":-45},"actions":[{"kind":"notes.create","title":"Outline: {title}","text":"{text}"}]}
Create a task 20 minutes after every event to back up the files
{"name":"Backup","trigger":"calendars.scheduled","schedule":{"anchor":"end","offset":20},"actions":[{"kind":"tasks.create","title":"Back up {title} files"}]}
For all events, omit prompt completely. Never check if the event has a time. For an event category, always include its meaning in prompt. The name alone cannot filter events.`,
  tasks: `A deadline is start, never end. For a reminder N minutes before it, schedule.offset is -N. Keep the minutes unchanged. Use tasks.confirmed for title confirmation or tasks.review for Update task with a writing prompt, format task, tasks.analyze. Set replaceManual only if requested. For preferences use tasks.analysis with tasks.instruction and text, tasks.estimate, tasks.tomorrow (value 0–23) or tasks.manual, no output prompt. For duplicate review use tasks.conflict with tasks.duplicates.
{"name":"Advance warning","trigger":"tasks.scheduled","schedule":{"anchor":"start","offset":-90},"actions":[{"kind":"tasks.remind"}]}
A task's title, subject or name is {title}. The task's notes, body, description or details are {text}. To retain both values in another tab, include "title":"{title}","text":"{text}" in the action. Copying never needs a prompt.`,
  notes: `For notes.checklist the checkbox content is {text}, the note's heading is {title}. To make a separate item from each unchecked line, set its title to "{text}" so every item gets its own name. Use the same field for an exclusion as for the item being tested. Example of a checklist action: {"kind":"tasks.create","title":"{text}","text":"Source: {title}"}. If creating OR editing, both notes.created and notes.changed must be present.`,
  agents: `Shortcut example: {"name":"Keep","trigger":"agents.hotkey","command":"Ctrl+Shift+D","actions":[{"kind":"notes.create"}]}. No filters on agents.run. Only manual triggers can send commands. Always retain {title} (the panel name) and {text} (agent output) when copying or creating items from agent events. To copy title and output use {"kind":"notes.create","title":"{title}","text":"{text}"}.
{"name":"Review","trigger":"agents.completed","actions":[{"kind":"tasks.create","priority":"important","title":"Review {title}","text":"{text}"}]}`,
  contacts: `For any contact email, use prompt to ask AI to write the body and pass it to the action as text "{text}". Example:
{"name":"Reintroduce","trigger":"contacts.changed","prompt":"Write a friendly email to reconnect with the person.","actions":[{"kind":"mail.draft","recipient":"{email}","title":"Hello","text":"{text}"}]}
Use {title} for the contact name, {email} for the address and {text} for the generated body. Do not invent a sender name. For missing values use contactEmails or contactPhones equals None.`,
};

export function draftInstructions(domain: Domain, functions: RuleFunction[]) {
  const available = triggerKeys.filter((key) => triggerDomain(key) === domain);
  const sources = Object.fromEntries(
    available.map((key) => [key, sourceNames[key] ?? triggers[key]]),
  );
  const applicable = (fields: object) =>
    Object.fromEntries(
      Object.entries(fields).filter(([field]) =>
        available.some((trigger) => supportsFilter(trigger, field)),
      ),
    );
  return `Generate ONE editable automation as compact JSON for ${domainNames[domain]}. Never run it. For impossible requests output {"unsupported":true}. Never invent IDs, permissions, destinations or addresses. Do not send unless explicitly requested. Use recipient, cc, bcc and url only when provided, or {email} for the current person.
Action kinds across tabs: ${JSON.stringify(actionNames)}
Use only when no direct action fits. Functions: {"kind":"general.operation","operation":{"name":"...","input":{}}}. Allowed input keys (* required) ${JSON.stringify(Object.fromEntries(functions.map((f) => [f.name, f.fields.map((p) => p.key + (p.required ? "*" : ""))])))}
For contacts.save with fromPrompt true use a writing prompt and format "contacts". Set includeProfiles if requested. For calendars.invite use a writing prompt with format "invitation". The default conversation windows for these formats are 100 and 50 lines respectively. Use messages.later with minutes for the message scheduler. Use messages.text for drafts and messages.send only when the user asks to send immediately. Other fields: limit, duration (minutes), fallback and context (linked records, described below). Put agent commands in text. Use {ai.localTime} for extracted time. Later actions can use {result}, {result.id}, {steps.1.id} or transform:{"prompt":"..."}.

Output schema in order:
- name (required), trigger (required key from ${JSON.stringify(sources)}).
- Only for typed text or hotkeys: command (exact binding, e.g. "Ctrl+Alt+Y"), arguments (boolean for text). Never turn an automatic event into a command.
- Use ${domain}.highlight to add a button for selected text or items. Do not set command or arguments. {text} is the highlighted content unless rewritten by the prompt. Use general.chat for an explicit request to hand a command to the assistant, not to generate a draft. It runs directly as the final action of a manual selection, shortcut or typed request. Other contexts require review.
- filters: literal comparisons only. Fields ${JSON.stringify(applicable(filterFields))}. Operators ${JSON.stringify(operators)}. Allowed values ${JSON.stringify(applicable(filterOptions))}. Default AND. Negate via join "andNot". OR means another event and filter group in orTriggers. Repeat the entire shared part on each branch, max 8 filters total. Keep the same binding.
- cooldownMs (optional): minimum interval between checks on one item, in milliseconds. Only if explicitly requested.
- schedule: offset is always an integer in MINUTES. For delayed actions use {"anchor":"start","offset":-20} for 20 minutes before deadline or event start. Positive offset for after. Use "end" for event end, "now" with positive minutes for any delay. Optional estimate:true subtracts task work time, late:"skip" or "now" controls past times. This creates a timer pair. Use general.timer with timer:{name,anchor,offset} only for a timer without follow-up.
- prompt: use for semantic matching (describe the category only, preserve single/multiple/fallback intent), or for AI generation. Never use keyword matching for meaning. Omit if copying or only literal filters. Preserve EVERY restriction in filters or prompt. Naming a rule does not constrain it.
${scopeFields(domain)}
- Only when requested, link full records from other tabs through context next to prompt, inside a step transform or on an agents.draft/send action. Example: "context":[{"tab":"mail","limit":3,"filters":[{"field":"title","operator":"contains","value":"invoice"},{"field":"sender","operator":"equals","value":"{sender}","join":"and"}]}]. Use one entry per tab. Each positive limit (default 5) counts the most recent matching records after filtering, never a current item or thread. Use account equals the supplied email address for a particular inbox. Never invent a mailbox ID. For alternatives in linked filters use join "or", within a group use "and" or "andNot". Allowed fields by linked tab: ${JSON.stringify(Object.fromEntries(domains.map((tab) => [tab, Object.keys(filterFields).filter((key) => supportsContextFilter(tab, key))])))}. Directions are Incoming or Outgoing. Linked comparison values may use trigger values like {title}, {email} and {sender}. Calendar links accept calendarDays with past and ahead non-negative day counts around today (default ${JSON.stringify(calendarContextDays)}), ordered by most recently updated.
- actions (required array of 1–8 flat objects, each with kind). For new tasks use tasks.create, optional priority urgent, important or unimportant. tasks.urgent and tasks.remind run immediately on existing tasks. Each label action has its own label and optional group. Keep the exact label and group names separately. Examples of action fields:
- Exclusive in one group: {"label":"Shipped","exclusiveGroup":"Order stage"}
- Named group with exclusivity off: {"label":"Returns","labelGroup":"Departments"}
- Only label allowed across every group: {"label":"Isolated","exclusiveGroup":"All"}. Use this only when explicitly requested.
- Without a group, omit both group fields. Use exclusiveGroup:null for an explicit opt-out.
Use requirePrevious:true on a subsequent action only when asked to skip it if the preceding action is skipped. For literal copies title defaults to "{title}" and text to "{text}". For generated content specify instructions only in prompt and deliver with text "{text}", never insert the instructions. Bindings: {title}, {text}, {sender}, {email}, {account}, {network}, {start}, {end}, {argument}, {selection}, {input}, {sourceTitle}, {sourceText}, {itemId}, {chatId}, {messageId}, {now}, {timezone}, {requestId}.
If the note title starts with A except X on creation or edit, make a task:
{"name":"Review","trigger":"notes.created","filters":[{"field":"title","operator":"starts","value":"A"},{"field":"title","operator":"excludes","value":"X"}],"orTriggers":[{"trigger":"notes.changed","filters":[{"field":"title","operator":"starts","value":"A"},{"field":"title","operator":"excludes","value":"X"}]}],"actions":[{"kind":"tasks.create"}]}
For a typed rewrite, reply or summary use general.input to return it in place, general.show to display. /fr translates the following text:
{"name":"Translate","trigger":"${domain}.command","command":"/fr","arguments":true,"prompt":"Translate the supplied text into French.","actions":[{"kind":"general.input","text":"{text}"}]}
${contextExamples(domain)}`;
}

function contextExamples(domain: Domain) {
  const rules = `${domainNames[domain]} rules:
${guidance[domain]}`;
  if (domain === "all")
    return `${rules}
The default context is the highlighted selection or command text. Use scope "item". Link a specific tab only if requested. An example for a button:
{"name":"Save to Notes","trigger":"all.highlight","actions":[{"kind":"notes.create","title":"{title}","text":"{text}"}]}`;
  if (threadSource(domain))
    return `${rules}
For requested context, include the fields next to "prompt" in the JSON. Examples:
Previews across different conversations or threads in this tab → "scope":"tab","historyLimit":7
Most recent 25 ${domain === "mail" ? "emails" : "nonempty lines"} in the same thread → "scope":"thread","historyLimit":25
An entire thread → "scope":"thread","historyLimit":"all"
For a single incoming item use "scope":"item". For a request to read all messages or emails include both "scope":"thread" and "historyLimit":"all". Label groups only affect label actions.
For text generation write only the instruction in prompt. The output field is always "{text}". Return generated text to the user with {"kind":"general.input","text":"{text}"}.
Return one JSON object. Preserve all filters and exclusions. Use only supported variables.`;
  return `For manual commands that request context, specify the history range in JSON next to prompt. For instance, process the latest six items from this tab:
{"name":"Digest","trigger":"${domain}.command","command":"/digest","prompt":"Summarize the supplied items.","scope":"tab","historyLimit":6,"actions":[{"kind":"general.input","text":"{text}"}]}

${rules}
The user's request follows. Translate meaning, not isolated keywords. Use only supported variables. Do not repeat the requested action in a condition. Return JSON with name, trigger, conditions if any, and actions.`;
}

function scopeFields(domain: Domain) {
  if (domain === "all")
    return '- Use scope "item" for the current selection. Never use "all" as a linked tab.';
  return threadSource(domain)
    ? '- scope, historyLimit: top-level fields next to prompt. These fields select the source history. For the current item use scope "item". For previews from this tab use scope "tab". For a conversation use scope "thread". Keep the requested count as a positive integer. A transform can use the same fields. Set skipUnchanged true only on request.'
    : '- Optional input fields for prompt or transform: scope ("item", "tab" or "thread" for a selected conversation), historyLimit (a positive integer for a specific window or "all" for the whole conversation), skipUnchanged (boolean). Omit unless explicitly requested.';
}
