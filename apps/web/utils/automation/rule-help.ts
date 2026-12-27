import { promptScope, scopeDescription } from "./prompt-scope";
import { triggersFor } from "./trigger-logic";
import { mailboxScope } from "./rule-editor";
import { takesArgument } from "./activation";
import {
  domainNames,
  triggerDomain,
  type ActionKind,
  type Domain,
  type Trigger,
  type Workflow,
} from "./workspace";

export const cooldownHelp =
  "Limit how often this automation checks the same conversation, thread or item. The interval starts when the trigger conditions pass, even if the AI finds no match. All alternatives share it. Zero turns it off.";
export const orHelp =
  "Start another group of conditions. A match in any group runs the same prompt and actions.";

export const stepHelp = {
  Trigger:
    "Choose the event that starts the automation. Open More options to filter it or set a cooldown. AND requires all conditions in a group to match the same item. AND NOT excludes a complete match. OR starts another group. One matching group is enough.",
  Prompt:
    "Optional. Leave blank to pass the trigger directly to the actions. Use it to check a condition or generate content. Choose how much context the prompt reads. Each action can also use its own instructions.",
  Action:
    "What the automation does when it matches. Actions run in order and can use the prompt’s result or an earlier action’s output. For Label as, choose a label group and check Exclusive within group to keep one matching label. All covers every label on that item.",
};

export type TriggerChoice = Trigger | "inbox" | "thread";

const shared = {
  highlight:
    "Select text or items, then click this automation in the highlight menu. The selection becomes the starting text for the prompt and actions.",
  command:
    "Type the phrase and press Enter in this tab. If additional text is allowed, anything after a space becomes input for the automation.",
  hotkey:
    "Press the assigned shortcut in this tab to run the automation with the current item as context.",
  timer:
    "Runs when the selected timer comes due. A Set timer action schedules it first and passes the original item to this automation.",
};
type SharedTrigger = `${Domain}.${keyof typeof shared}`;

const events: Record<Exclude<TriggerChoice, SharedTrigger>, string> = {
  "all.slash":
    "Runs when you submit a slash command that matches no specific command, including when you add text to a command that accepts none. The text after the slash is the input.",
  inbox:
    "Checks incoming mail in this mailbox, including replies to existing threads.",
  thread:
    "Checks new conversations in this mailbox. It also checks replies in threads where this automation has already run.",
  "mail.received":
    "Runs when you receive an email in the selected inbox or inboxes. The Label field checks the labels on that email.",
  "mail.sent":
    "Runs after you send an email from the selected inbox or inboxes. Drafts do not count.",
  "mail.inbox":
    "Checks email you receive or send in this inbox. The filters determine which emails qualify.",
  "messages.received":
    "Checks incoming messages. Conversation labels can also catch up on sync when content, the title or an automation changes. Set a cooldown to limit how often this automation checks each conversation.",
  "calendars.synced":
    "Checks events during calendar sync, including existing events. Useful for keeping labels up to date as events or automations change.",
  "calendars.created":
    "Runs when a new upcoming event appears after monitoring begins. An edit to an existing event has its own trigger.",
  "calendars.changed":
    "Runs when an upcoming event’s title, description, location, guests or times change. The prompt receives the updated event.",
  "calendars.scheduled":
    "Runs when an event gets a start and end time or those times change. Pair it with Set timer to act before or after the event.",
  "tasks.created":
    "Runs when a new open task with a title appears. Its deadline and work estimate may still be pending.",
  "tasks.confirmed":
    "Runs when you confirm a task title. Use it to extract a deadline or estimate the work from what you typed.",
  "tasks.review":
    "Runs when you click Update task in the editor. The automation can use the task’s current title and notes to revise its details.",
  "tasks.analysis":
    "Runs just before task details are calculated. Use it to set how dates, work estimates or manual edits should be handled for this task.",
  "tasks.calendar":
    "Runs when a task is ready for a calendar decision. A calendar action decides whether to add a timed or all-day event.",
  "tasks.conflict":
    "Runs when a task’s calendar check finds a possible duplicate. Use it to ask for a review before adding another event.",
  "tasks.changed":
    "Runs when an open task’s title or deadline changes. Editing only the notes does not start it.",
  "tasks.completed":
    "Runs when an open task is marked complete. The automation receives the finished task and its completion time.",
  "tasks.scheduled":
    "Runs when an open task gets a deadline or is rescheduled. Use Set timer to run another automation near that deadline.",
  "notes.created":
    "Runs when a new titled note has been idle for about 20 seconds, so the automation can use the text you just wrote.",
  "notes.changed":
    "Checks the updated title and body of an existing note after you pause editing for about 20 seconds.",
  "notes.checklist":
    "Runs once for each new unchecked checklist line after you pause editing. The line becomes the automation’s text and the note supplies its title.",
  "agents.run":
    "Choose Run beside this automation to start it yourself. Use it for repeatable work that should wait for your request.",
  "agents.completed":
    "Runs when an agent finishes a turn. Use it to act on the result without waiting for the whole conversation to end.",
  "agents.waiting":
    "Runs when an agent needs input, such as a decision or approval. It can alert you while the agent waits.",
  "contacts.created":
    "Runs when a new person appears in the combined contact list after the initial sync. The automation sees their linked profiles together.",
  "contacts.changed":
    "Runs when a known contact’s name, networks or saved details change. The automation sees the updated contact across linked profiles.",
};

type TriggerContext = Pick<
  Partial<Workflow>,
  | "command"
  | "arguments"
  | "cooldownMs"
  | "filters"
  | "historyLimit"
  | "orTriggers"
  | "format"
  | "scope"
>;

function mailboxHelp({
  direction,
  thread,
  stage,
}: NonNullable<ReturnType<typeof mailboxScope>>) {
  const scope =
    direction === "Incoming"
      ? "receive"
      : direction === "Outgoing"
        ? "send"
        : "receive or send";
  return [
    `Checks email you ${scope} in this inbox.`,
    thread === "New or continuing" &&
      "Includes new threads and replies in threads where this automation already ran.",
    thread === "Other reply" &&
      "Only includes replies in threads where this automation has not run yet.",
    stage === "Live" && "Skips historical mail processing.",
    stage === "Historical" && "Only runs when processing older mail.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function triggerHelp(
  trigger: TriggerChoice,
  rule?: TriggerContext,
): string {
  if (rule?.cooldownMs)
    return `${triggerHelp(trigger, { ...rule, cooldownMs: undefined })}\n${cooldownHelp}`;
  if (!rule?.orTriggers || trigger === "inbox" || trigger === "thread")
    return eventHelp(trigger, rule);
  return triggersFor({ trigger, orTriggers: rule.orTriggers })
    .map((t) => eventHelp(t, { ...rule, filters: undefined }))
    .join("\n");
}
function eventHelp(trigger: TriggerChoice, rule?: TriggerContext) {
  if (trigger === "inbox" || trigger === "thread") return events[trigger];
  if (trigger === "mail.inbox" && rule?.filters) {
    const scope = mailboxScope(rule.filters);
    if (scope) return mailboxHelp(scope);
  }
  const suffix = trigger.split(".")[1];
  if (suffix === "command" && rule?.command) {
    const domain = triggerDomain(trigger);
    const window = promptScope(domain, rule);
    return [
      `In ${domain === "all" ? "any tab" : domainNames[domain]}, type ${rule.command} and press Enter.`,
      takesArgument(rule)
        ? "You can add text after a space to give the automation more input."
        : "Use the phrase on its own.",
      window.scope !== "item" && `Context uses ${scopeDescription(window)}.`,
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (
    suffix === "command" ||
    suffix === "hotkey" ||
    suffix === "timer" ||
    suffix === "highlight"
  )
    return shared[suffix];
  return events[trigger as keyof typeof events];
}

export const actionHelp: Record<ActionKind, string> = {
  "general.input":
    "Puts the result back in the input where you started the automation. You can edit it before sending or saving.",
  "general.chat":
    "As the final action of a button, typed command or shortcut, asks the assistant in the current tab. Otherwise it prepares a command for you to review and run in Chat.",
  "general.show":
    "Shows the result for you to read. It leaves your input unchanged and sends nothing.",
  "general.timer":
    "Schedules a named timer for this item. A separate automation with the “Timer fires” trigger decides what happens when the time arrives.",
  "general.operation":
    "Runs a specific app function with the fields you supply. It can look up data for the next action or make an approved change.",
  "mail.label":
    "Adds the selected label to the email. A mailbox’s reply labels also update reply tracking and replace the previous reply label.",
  "mail.move":
    "Moves the entire email thread from its current folder to the folder you choose.",
  "mail.draftReply":
    "Saves an unsent reply in the existing email thread. You can review and edit it in Drafts.",
  "mail.archive":
    "Removes the thread from your inbox. It stays in your mailbox and remains searchable.",
  "mail.delete":
    "Moves the entire email thread to Trash or Deleted Items in its mailbox.",
  "mail.read":
    "Marks the whole email thread as read and leaves it in its current folder.",
  "mail.star": "Marks the email with a star or flag so you can find it later.",
  "mail.reply":
    "Sends a reply in the current email thread when the automation runs. Use Draft reply if you want to review the text first.",
  "mail.send":
    "Sends a new email to the specified recipients when the automation runs. Use Create email draft to review it first.",
  "mail.forward":
    "Sends a copy of the original email to the recipients you choose, with any extra message you provide.",
  "mail.spam":
    "Moves the whole email thread into the mailbox’s Spam or Junk folder.",
  "mail.webhook":
    "Sends details of the item that started the automation to the web address you enter. That service receives the data.",
  "mail.integration":
    "Calls a tool in a connected service using the mailbox’s integration. The selected tool determines what data is shared and what changes.",
  "mail.notify":
    "Emails the external sender to tell them their message was flagged as cold email. Senders in your own organization are skipped.",
  "mail.digest":
    "Adds the email to a summary you can review with other emails included in the digest.",
  "mail.chatDraft":
    "Shares a proposed email reply in the connected chat channel for review. The email stays unsent.",
  "mail.chatNotify":
    "Posts a notification about the email to the selected chat channel. People in that channel can see it.",
  "mail.draft":
    "Creates a new unsent email in the chosen mailbox’s Drafts folder with a recipient, subject and body.",
  "messages.label":
    "Applies the label to the conversation in Messages so you can filter the thread by that label.",
  "messages.send":
    "Sends the message immediately when the automation runs. Choose a conversation and approve sending before you enable it. Use Prepare message to review it first.",
  "messages.text":
    "Prepares editable text for the chosen conversation in Messages. You decide when to send it.",
  "messages.later":
    "Opens the message scheduler with the text and suggested delay filled in. Review the time and confirm to schedule delivery.",
  "calendars.label":
    "Tags the event in 1a2o so you can group or filter calendar events without changing the invitation.",
  "calendars.event":
    "Prepares an event with a title, start time and duration for review. You save it in Calendars.",
  "calendars.invite":
    "Prepares a meeting invitation for review. If no email is found, you can draft a shareable link or ask for the guest’s email.",
  "tasks.create":
    "Adds a task to Tasks using the title, notes and priority you specify. An optional delay sets its deadline.",
  "tasks.calendar":
    "Uses the task’s timing to create or update a calendar event. It can ask you to pick a calendar or review a possible duplicate.",
  "tasks.analyze":
    "Applies the prompt’s task timing and work estimate to the task. Manually edited timing is kept unless you allow replacement.",
  "tasks.estimate":
    "Tells task analysis how to estimate the time you’ll spend doing the work, separate from the time left until the deadline.",
  "tasks.tomorrow":
    "Sets the hour when “tomorrow” starts meaning the next calendar day. Before that hour, “tomorrow” means later today.",
  "tasks.instruction":
    "Adds guidance for analyzing this task, such as how to interpret a date when no time is given.",
  "tasks.timed":
    "Uses a task with a specific time to add a timed event to the chosen calendar.",
  "tasks.all_day":
    "Adds an all-day calendar entry for a date-only task, without assigning a time of day.",
  "tasks.duplicates":
    "Asks you to review potential matches with existing tasks or events before creating a duplicate calendar entry.",
  "tasks.urgent":
    "Marks the open task urgent as soon as this action runs. To wait until near the deadline, use a timer.",
  "tasks.remind":
    "Sends a task notification when this action runs. Use a timer to choose when the reminder arrives.",
  "tasks.manual":
    "Keeps timing you entered by hand when the task is analyzed again.",
  "notes.create":
    "Saves a new note. The title becomes its first heading and the supplied text becomes its body.",
  "notes.append":
    "Adds the supplied text to the end of the chosen note, keeping its existing content.",
  "agents.draft":
    "Prepares a prompt for the chosen agent with the context you select. You can edit it before starting the agent.",
  "agents.send":
    "Sends the prompt immediately using the selected agent’s permissions. The agent can start working without another confirmation.",
  "contacts.save":
    "Saves the supplied contact details. When extracting people from a prompt, it can update matching contacts and add new ones.",
};
