<p align="center"><img src="docs/branding/1a2o.png" width="128" alt="1a2o"></p>

# 1a2o

**Your mail, messages, calendar, tasks, notes, contacts, AI chat, and coding agents in one workspace.**

Turn a conversation into a calendar invite, a note into a task, or an email into an editable reply. 1a2o runs on your own host, with a desktop workspace and an Android companion. You choose which accounts to connect and [which AI handles each action](docs/ai-actions.md).

[Get started](docs/GETTING-STARTED.md) | [Explore by tab](#explore-by-tab) | [Performance](#performance) | [Android](docs/ANDROID.md) | [Screenshot gallery](docs/FEATURES.md) | [Backup and recovery](docs/SYNC.md) | [Architecture](docs/ARCHITECTURE.md) | [Releases](https://github.com/thencious/1a2o/releases)

![1a2o desktop workspace with the navigation sidebar, mail list and reading pane](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/mail.png)

## Performance

1a2o loads editors and account integrations as you need them. Mail keeps recent threads available during a refresh and skips repeated writes for unchanged messages. Editing a draft in Messages updates that conversation without rebuilding the rest of the list.

Three local updates on one Windows PC took **97.3, 80.2 and 86.5 seconds** from launch through cleanup. The server was ready after 96.0, 78.9 and 85.3 seconds. The build took most of that time. The final switch took 0.85–1.22 seconds. [Timing details and how to repeat the measurements](docs/PERFORMANCE.md#update-timings)

The generated web release occupied **96.5 MB** after the sidebar change and **94.4 MB** on the repeat build. These sizes include browser files retained for open tabs and exclude dependencies, shared assets, caches and personal data. [Performance details](docs/PERFORMANCE.md) cover per-tab downloads, startup, mail storage and offline editors.

## Explore by tab

[Home](#home) | [Mail](#mail) | [Messages](#messages) | [Calendar](#calendar) | [Tasks](#tasks) | [Notes](#notes) | [Contacts](#contacts) | [Agents](#agents) | [Tools](#tools) | [Settings and Android](#settings-and-android)

Drag tabs to reorder them and drag panel dividers to resize the workspace. On desktop, press **Ctrl+B** or **⌘B** outside a rich text editor to toggle the sidebar. Refreshing restores the sidebar and the expanded or collapsed state of **Mail** and **Tools**.

The orange triangle beside **Settings** counts active warnings. Click it to check a connection or retry a sync without moving the page. The **Warnings** panel at the top of **Settings → General** shows active issues and lets you review dismissed ones. Recovered connections clear automatically. On small screens, an orange dot on the navigation button signals a warning.

## Mail

A Gmail and Outlook client built on [Inbox Zero](https://github.com/elie222/inbox-zero), expanded into 1a2o's Mail tab. This repository preserves that fork relationship and its license.

- All accounts by default, with individual mailbox views and account colors.
- Compact mail lists, cached recent mail and tag counts, and a separate reading column. When a thread has a draft, Mail loads the latest incoming message first and prepares the draft when you open the composer.
- AI classification, multi-label filters, category focus, and editable automations.
- Compose, drafts, reply, forward, attachments, scheduled sending, and reminders.
- Use **↑** and **↓** to move through mail. The list and reader both show the receiving address.
- Expand **Mail** for Sent items, Drafts, Archive and, when nonempty, Deleted items. The last known count keeps Deleted items visible while other tabs load. Click **Mail** to return to the inbox.
- On Windows, 1a2o checks incoming mail for each Gmail and Outlook account every two minutes. If reads keep failing for five minutes, the warning names the mailbox and Windows sends a notification, even while cached mail is visible.
- Use **Retry sync** in the **Warnings** panel under **Settings → General** to request a refresh and verify incoming mail. If authorization has expired, **Reconnect account** opens consent for the affected mailbox. The monitor also checks for changes to the Windows proxy after sustained failures.

![Mail: combined inbox and reading pane](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/mail.png)

A generated reply opens as an editable draft beneath the incoming email.

![An incoming workshop question and an editable auto-drafted email reply](docs/illustrations/mail-autodraft-workspace.png)

## Messages

One conversation list across linked messaging accounts, with the newest message from each conversation. Groups are included and Discord servers are excluded. During setup or in Messages settings, choose **Connect apps directly** to sign in to each network, or **Connect with Beeper** to use accounts managed by Beeper Desktop. You can use both in one inbox. Each conversation shows its connection in the header.

- Platform filters and Business, Casual, Notification, and Other labels.
- Ctrl-click selection and conversation combining, with optional contact combining.
- Combined histories retain platform colors. Choose the account used for the next message.
- Drag in files or paste images and review the attachments before sending. Outgoing bubbles appear immediately and update as delivery status changes.
- Preview links and play supported YouTube, Vimeo and Loom videos inside the conversation.
- Replies, mentions, editing, reactions, recall, forwarding, and read receipts **where the network exposes them**.
- `/draft` writes an editable reply in the current message box. Add instructions after the command to guide the reply. You can also run it in the scheduler or while editing a scheduled message.
- `/later` opens a message scheduler for the selected chat. Include the message after the command or enter it in the scheduler. Choose a delay, pick a date and time, or type `MMDDHHMM`. To draft there, type `/draft` with optional instructions and press **Enter** or choose **Run automation**. Review the reply, then choose **Schedule** for a new message or the checkmark to save an existing one. Generating the draft leaves the scheduled time and any previously saved message unchanged. If you add extra actions to the draft automation, the scheduler lists them and asks before running them.
- Each chat can have multiple scheduled messages. Click a preview or time to edit it inline, or use the row controls to send now or cancel.
- `/invite` prepares a meeting from recent conversation context and contacts. `/add` extracts and combines contact information. Typing `/` shows suggestions and the AI command indicator in the composer. Enter submits the text you typed. Use Tab to complete a suggestion or use the arrows and Enter to select one.

![Messages: conversation list and thread](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/messages.png)

[Message commands and meeting setup](MESSAGE-COMMANDS.md)

Run `/invite` after agreeing on a time. Review the guest, time zone and meeting details before sending. If there’s no guest email, choose **Prepare link** to save the event and draft a message with the meeting link, or **Ask for email**. In-person meetings get an add-to-calendar link. You send the message yourself. The **Edit meeting invitation** action controls these options for built-in and custom automations.

![/invite turns an agreed time and guest address into a calendar invitation for review](docs/illustrations/invite-workspace.png)


Run `/add` after an introduction. The result appears above the message box.

![/add captures the name, studio, email and phone number from an introduction](docs/illustrations/add-workspace.png)


Here, `/draft Keep it casual. Say Thursday at 2 and ask who to look for.` puts an editable reply in the composer.

![/draft uses the conversation and tone instructions to prepare a pickup reply](docs/illustrations/draft-workspace.png)

## Calendar

Choose **Monthly** or **Weekly** under **Settings → Calendars → Default calendar view**. Press **W** or **M** in Calendar to switch the current view.

- Google and Outlook calendars together in month and week views, with cached events across restarts. In Week view, click a half-hour slot to create an event or drag across slots to choose its duration. Use the all-day row for date-only events.
- Press **W** for week, **M** for month, **T** for today, and **Left/Right** for the previous or next period. **C** or **N** creates an event. With an event focused, **Enter** or **E** opens it and **Delete/Backspace** opens delete confirmation. In the editor, **Ctrl/Cmd+Enter** or **Ctrl/Cmd+S** saves and **Esc** closes.
- Click a date for an editable single-day timeline; use its **+** control to create an event.
- Drag to move events and Alt-drag to copy, with protection against copying into the original position.
- Distinct colors for visible calendars, persistent visibility/archive choices, and a default calendar.
- Provider-supported event editing, attendee invitations, and Google Meet or a configured Zoom meeting link.

Calendar permissions still apply: read-only originals remain read-only, while an editable copy can be created in a writable calendar.

![Calendar: unified month](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/calendar.png)
![Calendar: single-day timeline](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/calendar-day.png)

## Tasks

- Quick task entry, Overdue, Urgent, Important, and Unimportant sections, and a separate Completed view.
- Select a task to edit its title, priority and effort in the detail pane. Press **Enter** in the title to start writing Markdown notes. Use checklists, undo and redo, or **Add to Notes**.
- Choose **Set due date** for Today, Tomorrow or a specific date. Time is optional. Click an existing deadline to change or clear it.
- Choose **Set timing with AI** to extract a deadline and estimate the work from the title and notes. You can adjust either value manually.
- Calendar creation for explicit events and deadlines, including all-day items and duplicate-event review. Routine checks run silently. If a task needs attention, the warning triangle beside **Settings** opens the task’s timing, automations and calendar controls.
- Configured phone reminders, Windows notifications, and attention indicators.

![Task priorities and a Markdown checklist in the detail pane](docs/illustrations/task-detail-workspace.png)

In this example, the note asks for a signed proof by Thursday at 3 PM. The editor shows that deadline alongside the 30 minutes needed for the review.

![Tasks extracts a deadline and a 30-minute estimate from a natural-language reminder](docs/illustrations/task-ai-workspace.png)

## Notes

- Obsidian-style live Markdown editing: syntax reveal, headings, lists, checkboxes, tables, callouts, code highlighting, math, and source mode.
- Links between notes, note embeds, search, manual drag ordering, and date sorting/filtering.
- Automatic first-line titles and compact creation/edit timestamps.
- **Add to Tasks** summarizes the note into a task and detects its time; missing times use a nonblocking prompt.
- Immediate local saving, backend persistence, encrypted cloud backup, and retained recovery history.

![Notes: live Markdown and date controls](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/notes.png)

The editor integrates [like_obsidian_md_viewer](https://github.com/zacharyyamaoka/like_obsidian_md_viewer), derived from atomic-editor, while retaining 1a2o's interface. [Editor attribution](apps/web/vendor/obsidian-editor/SOURCE.md)

## Contacts

- A unified directory from email address books, supported messaging accounts, and LinkedIn imports.
- Automatic duplicate matching retains distinct details, aliases, and links to original profiles.
- **Ctrl-click contacts, right-click, then Combine contacts** for manual combinations, including different names and multiple profiles on the same platform.
- Combined contacts still appear under each relevant platform filter, and combinations persist across source refreshes.
- Optional LinkedIn browser-session sync from its account row. The provider determines which emails, phone numbers, and profiles are available.

![Contacts: combined profiles](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/contacts.png)
![Contacts: manual combination](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/contacts-combine.png)

[LinkedIn connection guide](LINKEDIN-CONTACTS.md)

## Home

Choose panels for recent mail and messages, calendar, tasks, a quick note and a desktop agent. Open **Chat** from the Home header for the workspace assistant.

### Chat

- An in-app assistant with access to application data and tools across workspaces.
- Sign in to ChatGPT or use OpenRouter. An enabled ChatGPT model also handles complex requests when Codex is unavailable, unless you choose a different provider for them.
- Model and thinking-level controls beside the input, with account controls tucked away.
- Shift+Up/Down changes thinking level; Ctrl+Shift+Up/Down changes model.
- Attachments, contextual slash requests, and an **Open in ChatGPT** shortcut.

![Chat: model controls and contextual assistant](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/chat.png)

## Agents

Desktop coding-agent sessions with live CLI output and native terminal input.

- Open a new chat or resume an existing conversation from the conversation picker.
- Open up to four panels per row. Drag a title to reorder panels, click it to focus the session or double-click quickly to expand.
- To rename a conversation, click its title twice with a short pause between clicks. On Android, press and hold the title. Press Enter or click outside to save, or press Escape to cancel.
- Use **Show Chat editor** or **Show CLI editor** in an agent title bar to switch editors on the same thread. Set the default under **Settings → Agents → Default agent editor**. Use Enter to send or steer, Shift+Enter for a newline, and Ctrl+Enter to queue during a turn. Both editors share the unsent text saved on this device. Queued attachments are also saved locally. Restored queues wait for Resume.
- Type `/` for commands, `@` for workspace files and previous chats, or `$` for skills. Attach or paste files, annotate a screen capture, or use the voice controls when available. Model, effort, permission and optional follow-up prediction controls are in the composer settings.
- Read Markdown, equations, Mermaid diagrams, images, tool output, and diffs inline. SVG and HTML blocks have editable previews and downloads. Interactive HTML runs in an isolated frame. Click a referenced workspace file to preview or download it.
- In **Chat editor**, click an image, video, audio clip or PDF to preview it. Press **Esc** to close. For a local file, **Open folder** opens its containing directory. Files over the 16 MiB preview limit still offer **Open folder**.
- Chat editor shows live command and tool activity. Background terminal waits include the command preview and elapsed time when available.
- Click a panel’s clock for the compact scheduler. Pick a call, edit the prompt, or use **+** for a blank prompt an hour after the previous timed call. The first timer uses the next five-hour reset when available, otherwise the weekly reset. Press **Enter** to schedule or **Shift+Enter** to insert a line.
- New scheduled calls **follow the panel**. The active CLI or Chat editor supplies the model and thinking level, including changes made while a call waits. Click the model or thinking level to override it for one call. Choose **Follow panel** to restore the link.
- With the scheduler focused, **Shift+↑/↓** changes thinking level and **Ctrl+Shift+↑/↓** changes model. You can also scroll over either value or its dropdown. The timer shows hours and minutes, switching to minutes and seconds below an hour. **×** closes the scheduler and keeps the calls queued. The trash icon cancels the selected call.
- **Agents → Scheduler** lists scheduled prompts across all panels. Search by conversation, prompt, model, or thinking level and drag the divider to resize the editor. Use **New task** to pick an agent, or select a task to edit its prompt, timing, model, thinking level, and working folder. Pause, resume, and cancel calls individually.
- Click the time and choose **Non-urgent** to schedule a one-time call near the weekly Codex reset. By default, the last 24 hours of the week must have started and more than 10% of the weekly allowance must remain. Adjust both values per call. The local scheduler waits for fresh usage data and checks again before starting. If the window passes, the call waits for the next eligible window. The desktop host must be running to deliver calls.
- Windows notifications and attention indicators when supported agent events require a response or report completion.

**Agents on Android** uses the desktop Chat editor and scheduler. The phone lists open and saved conversations together, most recent first. Each profile picture shows the agent’s status. Read a saved conversation without opening a PC panel, then send a prompt to resume it on both devices. You can also create an agent, attach files, review requests, steer or stop work, and schedule prompts. Closing a live panel closes it on the PC. Codex runs on the PC over a paired, encrypted connection. [Set up phone access](docs/PHONE-AGENTS.md).

![Agents: terminal panels and scheduler](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/agents.png)

## Tools

<a id="rules"></a>

### Automation

Open **Tools → Automation**. Choose **All** for commands, shortcuts and selection buttons that work across tabs. Choose Mail, Messages, Calendars, Tasks, Notes, Agents or Contacts to limit an automation to that tab. Choose **Add Automation** or click a row to edit it.

**Create with AI** works the same from every tab. Describe what should start the automation and what it should do. For example, “When I finish a task, save its title and details in a new note” opens under **Tasks** with **Create note** as the action. Shared shortcuts and selection buttons go under **All** unless you specify a source. Review the trigger and actions before saving.

**All → AI command** handles slash requests that have no matching typed trigger. The active tab gets first choice, followed by shared commands. For example, `/draft shorter` runs the draft automation. With the original settings, `/invite` prepares an invitation and `/invite another person` goes to the assistant because the invitation trigger takes no arguments. Disabling the fallback keeps unmatched slash requests in the composer.

**Highlight button** puts an automation next to highlighted text or a deliberate selection of items. Select a passage and choose **Save to Notes** or **Add to Tasks** to try it. These buttons use the selection directly. You can edit the prompt, action or name, or turn either button off. Selecting content alone never runs an automation.

1. **Trigger** — Choose an event such as a new email, message, task or note. You can also choose **Typed text**, **Hotkey** or **Highlight button**. The editor flags duplicate triggers, ambiguous phrases, the standalone `/` menu and reserved shortcuts.
2. **Prompt** — Leave it blank for a direct action. Otherwise describe when the automation applies, what to generate, or both. For example, “If this is an invoice, summarize the amount and due date” checks for an invoice before generating a summary. For **This thread**, choose **All** or **Most recent** and enter a count. Mail counts emails and Messages counts nonempty lines. Use **More options → Include context from** to add matching records from other tabs. **New email** and **Sent email** conditions use up to eight earlier emails by default in both one inbox and **All inboxes**. Explicitly choosing the same count keeps the automation active for bulk labeling, which uses email previews.
3. **Action** — Pick a destination or choose **General**. **Return to input** inserts the result in the field where you ran the automation. **Show result** displays it without editing. **Use app function** lists the app functions available to Automation. Choose a function, fill in its inputs, and review what the automation can read or change before enabling it.

| Goal | Trigger | Prompt | Action |
| --- | --- | --- | --- |
| Save a selection | All · Highlight button | Leave blank | Notes → Create note |
| Pass an unmatched command to Chat | All · Unmatched slash command | Leave blank | General → Run AI command |
| Draft a reply | Messages · `/draft` | Write the next reply using the 50 most recent nonempty lines and any instructions after the trigger | General → Return to input |
| Save contact information | Messages · `/add` | Extract contact details from up to 100 recent lines | Contacts → Save contact details, optionally including verified participant profiles |
| Prepare an invitation | Messages · `/invite` | Extract meeting details from up to 50 recent lines | Calendars → Edit meeting invitation, with an editable fallback if the guest’s email is missing |
| Schedule a message | Messages · `/later` | Leave blank to use the text after the trigger | Messages → Open message scheduler |
| Analyze a task | Tasks · Task title confirmed or Update task clicked | Extract the deadline and estimate focused work | Tasks → Apply task details |
| Rewrite selected text | Notes · a hotkey | Make this passage clearer and keep the meaning | General → Return to input |
| Keep a follow-up list | Messages · New message containing “can you” | Summarize the request | Tasks → Create task, with an optional due time |
| Look up a contact | Messages · `/lookup` | Leave blank | General → Use app function → Contacts · Search with the text after the trigger, then write a summary before returning it to the input |
| Reschedule a message | Messages · `/reschedule` | Extract a new date and time from the text after the trigger | Messages · Scheduled, then Messages · Update scheduled using the first item’s ID and revision and AI · Local time |
| Respond to a meeting | Mail · a hotkey | Leave blank | Mail · Respond to invitation, with the selected mailbox and response |

**Timers** use two ordinary automations. In any tab, select **General → Set timer** as an action and name the timer. In another automation on the same tab choose **Timer fires**, select that timer and choose what to do. You can also select **Timer fires → + New timer** to create both automations in one save. Each automation has its own filters, optional prompt and actions. Several automations can listen to one timer.

If you come back more than 24 hours after a timer was due, only actions with **Run if over 24 hours late** can catch up. The built-in urgency actions have this checked. Leave it unchecked for time-sensitive alerts. A skipped step only blocks actions that require it or use its output.

For example, **Deadline set or changed** sets an urgency timer 12 hours plus estimated work before the deadline. **Timer fires · Urgency** marks the task urgent. Edit the first automation to change the time or the second to change the result. A separate timer sends a start-work alert at the deadline minus the work estimate. The **Deadline** timer groups overdue tasks under **Urgent** through its own listener. When the calculated time has already passed, choose whether to fire immediately or skip the timer. Use **Test** to preview dates and offsets. Timers are saved locally. The background service runs their actions and checks the source before delivery. Eligible phone alerts can be queued in advance with ntfy.

You can chain actions. A field can use the original item, the text after the trigger, the selection, a prompt result, or a previous action’s result. For a custom template, `{text}` is the written text or the original text when no writing prompt ran. `{result.id}` reads the previous action’s ID and `{steps.1.id}` reads the first action’s ID. A field such as **AI · Local time** asks the writing prompt to produce a separate value. An ambiguous or missing required value stops the action.

Under **General → Use app function**, pick a conversation, agent, task, note, contact or calendar by name where available. Forwarding takes the original message and all available attachments. To combine conversations, choose each conversation in order and decide whether to combine their contacts too. Scheduled message edits check the original conversation and revision. A changed delivery stops the automation so it can be reviewed.

Use **Messages → Send message** for immediate delivery to a chosen conversation, or **Prepare message** for a draft. In Mail, **Send email** creates a new outgoing email and **Reply** uses the selected email and its thread. Each send requires approval in the editor. **Test** previews the automation without delivery. For background events, **Run AI command** leaves the command for review before it can run in Chat.

A returned draft never sends itself. If the editor changed while an automation was working, find the result in the conversation or the originating tab’s automation results. A background trigger has no active input, so use a specific destination for unattended changes. Provider permissions, supported account features and explicit approvals still apply. Automations cannot change their own definitions, replace an entire workspace or read private connection credentials.

To use a text trigger, type it and press **Enter**. A phrase can be as short as `!!` or as specific as `quick reply`. Enable **Allow additional text after a space** to pass along instructions. Press **Ctrl + ;** to find and run an automation from the active tab, including from the Agents terminal. Pasting a message keeps it literal.

The app determines how to use the prompt. Saving contact details from a prompt, preparing an invitation and analyzing a task automatically use the fields required by each action. If two actions need different information, you can give either action its own instructions.

When you save a new or changed prompt, the automation stays off while the app checks what you want to do. The check uses **Create automations from a description** with your instructions, trigger and action types. It doesn't need samples from your conversations. Clear instructions restore the intended on/off state. If a question comes up, edit the prompt and select **Save prompt**. **Later** leaves the automation off with a warning beside its name and in **Settings**. Select either warning to continue. You can retry an unavailable check. Actions requiring approval still ask for confirmation.

Automations run from top to bottom. **Prompt** holds instructions and context selectors. In **Action → Label as**, use **Label group** to choose a saved name or type a new one. **Exclusive within group** lets the first matching exclusive label replace the others in that group. Uncheck it to keep the group name and allow labels to coexist.

The built-in **All** group covers every label on the target item. With **Exclusive within group** checked, the first matching exclusive **All** action takes precedence over named groups and leaves only its label, including on items with manually assigned labels. Mailbox states such as Inbox, Sent and Unread are preserved. This affects future automation runs and leaves other threads, chats and events alone.

The standard **Conversation status** group contains **To Reply**, **Awaiting Reply**, **FYI** and **Actioned**. A later event can replace **To Reply** with **Awaiting Reply** on the same thread while keeping **Urgent** in a different group. The same principle applies to chats and calendar events.

A single automation can set labels in several groups. Exclusivity applies only to label actions. Independent actions run for every matching automation, even when one label loses. Select **Require action 1** on the second action when it should run only if the first runs. Existing paired reply drafts keep this dependency. The app also preserves numbered references to prior results when a step is skipped.

Each linked tab has its own **Most recent** count. Under **Prompt → More options → Include context from**, pick a tab and select **+ Filter**. Filters run before the count. Use **AND** and **AND NOT** inside a group or **OR** to start a different group. These filters select reference material for the prompt. The **Trigger** still decides when the automation runs.

For example, in a Messages automation choose **Mail**, pick an inbox and set **Most recent** to **3**. Choose **Subject contains Invoice** and **AND → Sender equals `{sender}`**. The prompt receives the three newest matching emails with their visible body text. Enter a fixed name or select a trigger value. `{sender}` compares names, so use **Email address** for a precise match when you know the address. A missing trigger value skips that filter group.

Mail combines selected inboxes by delivery time and skips drafts, spam and trash. Messages counts whole messages. Tasks and Notes use their last edits. Calendars orders matching events by last update within the chosen number of days back and ahead. Contacts uses local edits, connection dates or the source sync time when available. Agents includes visible prompts and replies. File attachments contribute names only. The same picker is available on writing steps and agent commands.

A live prompt shares selected content with its configured AI provider. Saved preview links keep their original access until you choose **Use full content**. If the selection is too large, lower the count or add a filter.

Matching uses the configured classification model for Mail, Messages or Calendars, including when you add context. The remaining tabs use **Match or write content for an automation** for matching. Changing the context changes the evidence available to the automation. The preview uses sample content and does not send messages or modify your accounts.

To cover uncategorized items, name a label anything you like and give its automation a prompt such as “Match items that fit none of the other supplied categories.” The label name has no special behavior. Automations that use extra history or linked tabs evaluate their prompts separately.

Under **Trigger**, open **More options** to filter events and set a **Cooldown** in days, hours, minutes, seconds and milliseconds. The interval starts when the trigger conditions pass, before the AI check. Each automation tracks each conversation, thread or item separately. Its OR alternatives share one interval. An automation without a selected item uses one interval for that automation. Remove the cooldown with **×** or enter zero to check every event.

The four starter conversation labels use **New message** with a rolling one-day cooldown. A new chat is checked immediately. Changed conversations can catch up on sync after the interval expires. Unchanged conversations cost no extra checks. To run **Business conversations** on demand, select **Hotkey**, record a shortcut and remove the cooldown. Clear the prompt to apply the label every time. Select **New message** to restore automatic classification.

- In **Mail**, choose **New email** or **Sent email** and select the inbox or **All inboxes**. Use **OR** to cover both events. An automation can create a note, add a task, or apply a label.
  - Choose **Label** alongside **Subject** or **Sender** to compare labels already on an email. **Label equals To Reply** matches even if the message also carries other labels. **AND NOT** excludes a label. Each comparison uses the individual label name.
  - Use **Label as** for any label, including **To Reply**, **Awaiting Reply**, **FYI** and **Actioned**. Applying a configured reply label updates follow-ups. The editable **Conversation status** group controls which labels replace each other. **Settings → AI actions → Match mail to automations and labels** controls the model for both reply labels and other mail labels. **Draft from the email thread** uses the existing confidence threshold and creates an editable draft.
  - **Cold Email** is checked first. Its sender history check and separate decision prevent unsolicited outreach from also getting a reply draft. Below the Mail automations, **Settings** shows **Detect cold email** and **Auto-archive cold email** for the current mailbox. Select the **Settings** heading to open the same controls in **Settings → Mail**. Archiving applies to new matches only. **Learned patterns** controls AI sender learning across mailboxes. Manual corrections still apply.
  - Historical tagging batches up to ten emails per request, applies labels only and checks pending labels against the current automations before retrying.
- In **Messages**, edit or disable `/add`, `/invite`, `/draft` and `/later` alongside your label automations. Change a trigger, instructions, conversation length or scheduling defaults, or restore the original with **Reset command**.
- In **Calendars**, prepare notes before a meeting or create a follow-up afterward. In **Notes**, turn new unchecked Markdown items into tasks.
- In **Tasks**, edit the **Before task analysis** automations to set the late-night cutoff, date interpretation, work estimates and how to handle manual edits. **Task title confirmed** and **Update task clicked** control when to analyze and where to put the result. **Task ready for calendar** handles timed and all-day events. **Calendar conflict found** controls duplicate review. Turning off review leaves conflicting events untouched.
- In **Agents**, choose a conversation and the tabs to share as context. Draft a command for review or explicitly allow a command to run. Agent completion and input requests can trigger other actions without starting another agent turn.
- In **Contacts**, use new or updated records to create follow-ups or draft introductions. Email and message drafts remain available for review. Calendar proposals open in the event editor.

In **Test**, choose a trigger and enter sample data. **Test automations** previews direct actions. **Test with AI** uses your selected AI provider to check conditions and preview generated content. For a command, enter the trigger and any arguments in the first field, then supply the sample conversation separately. You can test up to ten unchecked items from a note at once. The preview shows which automations matched and how text passes between actions. If a step needs a live result, such as a newly created task ID, the preview flags it. Neither test sends messages or changes your data.

**History** shows results, retries and failures. The desktop service saves observed events locally before advancing its sync cursor and retries failed preparation for up to 24 hours. Completed steps are skipped on retry. If a write may already have gone through, check its destination before trying again.

![Tools → Automation](docs/screenshots/rules.png)

### AI usage

In **Tools → Usage**, choose **Calls**, **Tokens**, or **Reported cost** to compare OpenRouter Free, selected OpenRouter models, ChatGPT, Codex, Agents, and voice services. Select an AI type to filter the chart, features, models, recent requests, and saved history. The hourly view uses the selected UTC day. Seven-day and 30-day charts end on that day. Click a day to inspect it.

A retry counts as another request. Local blocks are listed separately. Linked Codex conversations can use several model steps per turn, and voice sessions count when they start. Current OpenRouter limits and available Codex account snapshots stay separate from historical totals.

Costs use provider-reported charges. A dash means data was unavailable. Subscription fees and price estimates are excluded. The local usage database records counts, model and feature names, timing, and outcomes without storing prompts or replies. Earlier OpenRouter records are retained even when prices and token counts are missing.

![AI usage by provider and feature with example data](docs/screenshots/usage.png)

### Cleanup

Bulk unsubscribe defaults to all inboxes and all time, with a mailbox selector, sender counts, read rates, and resumable history scanning. Additional cleanup and integration tools live here rather than adding more main tabs.

![Tools: bulk unsubscribe](docs/screenshots/bulk-unsubscribe.png)

## Settings and Android

Open **Settings** from the sidebar. Use the tabs across the top to configure accounts, choose a calendar view, set the default agent editor or manage shared Tasks & Notes preferences.

**Create with AI** and occasional complex work like interpreting deadlines and preparing meeting briefs prefer a signed-in **Codex** plan, then an enabled ChatGPT model. Without either connection, the local installation uses OpenRouter Free. Codex runs in a temporary session without opening an Agents panel. Routine tagging and bulk summaries keep their usual providers.

Under **Settings → AI actions**, choose a provider for one action or an entire section, including actions hidden by search. Saved choices take priority. Choose **Restore recommendation** to follow available connections again.

Choosing **Agents** opens a new panel for each AI request. A multi-step action can open several panels. Voice features use separate audio services. See the [full action and provider list](docs/ai-actions.md) and track requests in [Tools → Usage](#ai-usage).

- Connected accounts, calendar permissions and visibility, default calendar/meeting service, AI accounts, devices, and cloud recovery settings.
- Windows startup/background operation, notifications that open the appropriate workspace, attention dots, and taskbar attention.
- On Windows, update progress appears at the bottom right. The current app stays available while the new version builds and passes its startup checks. The installer keeps the previous web release for rollback.
- Pair Android with a one-time code/QR instead of signing into every provider again. To grant separate access to PC agents, use **Settings → Agents → Pair phone** after connecting a relay.
- Android shares the backend's accounts and data, supports files/media and optional background notifications, and retains local Tasks/Notes copies.

![Settings: encrypted sync and recovery](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/cloud-sync.png)
![Settings: Android pairing](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/android-pairing.png)

[Download the signed Android APK](https://github.com/thencious/1a2o/releases/download/android-v1.2.2/1a2o-android.apk) | [Android setup](docs/ANDROID.md) | [Private sync and recovery](docs/SYNC.md)

## Install and connect

Start with [Getting started](docs/GETTING-STARTED.md), then follow the [local server guide](LOCAL-SETUP.md). The backend runs on your Windows computer or a self-hosted server. Provider OAuth apps and API keys are supplied by the installer; credentials are not included here.

Mail, messaging, calendars, agents, and AI need their configured services. Independent messaging runs on the backend host. Windows x64 prepares the selected connector on demand with Git, Python 3.11+ and the local Node installation. The host must be running for live messages. Networks control which history and actions are available. Beeper Desktop is used only for a previously connected Beeper inbox. Android needs a reachable backend for live provider operations; Tasks and Notes retain local copies and can sync with the configured private cloud independently.

Tasks and Notes save locally. The desktop uploads encrypted edits and listens for changes from other devices. Paired clients can sync directly when the host is unavailable. Startup, reconnection and a 30-minute safety check catch missed changes. Revision checks and recovery history protect concurrent edits. [Sync, account migration and recovery](docs/SYNC.md)

### Updating on Windows

After pulling the latest changes and installing any new dependencies, run `Build 1a2o.cmd` or the following command from the repository root.

```powershell
node scripts/local-openrouter/local.mjs build
```

The command builds, checks and activates the update. If the startup check fails, the current version stays active. See [release layout and recovery](docs/PERFORMANCE.md#release-layout-and-recovery) for rollback instructions and what they restore.

## OpenRouter usage

The optional gateway persists request counters and cooldowns and resets daily quotas at **00:00 UTC**. Set limits to your actual provider allowance. Model-specific rate limits still apply after adding credits.

The configured existing-mail classifier uses batches of up to ten emails, an old-mail budget of 500 calls/day, and reserved capacity for new mail and interactive work. **Tools → Usage** shows recorded calls, including failures. AI features send selected content to the configured provider.

If a model returns a response and the local usage log fails to save, 1a2o keeps the response without repeating the paid request.

## Working on 1a2o

Start in the workspace's route under `apps/web/app/(app)/[emailAccountId]/`. Browser, Windows and Android share the web interface. The desktop and Android projects own their platform integrations.

| When changing | Start here |
| --- | --- |
| Shared shapes, controls, typography and themes | [Workspace UI guide](docs/WORKSPACE-UI.md) and [theme tokens](apps/web/public/open-todo-zero/workspace-colors.css) |
| A tab, its tools or navigation | [Workspace navigation](apps/web/utils/workspace/navigation.ts) |
| Shared filter controls, label chips or list selection | [Workspace components](apps/web/components/workspace) and [selection hook](apps/web/hooks/useListSelection.ts) |
| Mail syncing, search or attachments | [Mail protocol](packages/mail-core), [SQLite store](packages/mail-sqlite) and [server adapter](apps/web/utils/mail-api) |
| Contacts, chat histories or message commands | [Contacts](apps/web/utils/contacts), [Messages](apps/web/utils/messages) and [messaging adapters](apps/web/utils/beeper) |
| Tasks and Notes across web and offline clients | [Editor assets](apps/web/public/open-todo-zero), [host services](apps/web/utils/todo) and [sync worker](scripts/sync/workspace-sync.mjs) |
| Automation triggers, prompts and actions | [Automation editor](apps/web/app/%28app%29/%5BemailAccountId%5D/automation), [execution](apps/web/utils/automation/execute.ts) and [app functions](apps/web/utils/automation/available-functions.ts) |
| Calendars, bookings or AI assistant automations | [Calendar](apps/web/utils/calendar), [scheduling](packages/scheduling) and [assistant tools](apps/web/utils/ai/assistant) |
| AI provider selection, retries or usage tracking | [Model requests](apps/web/utils/llms), [action routing](apps/web/utils/ai-routing) and [OpenRouter gateway](scripts/local-openrouter/gateway.mjs) |
| Windows updates and performance tests | [Release builder](scripts/local-openrouter/release-build.mjs), [package storage](scripts/local-openrouter/release-storage.mjs) and [benchmarks](scripts/performance) |

The [architecture guide](docs/ARCHITECTURE.md) maps the remaining services, explains how data crosses process boundaries, and lists build and regression commands.

## Screenshots, source, and licenses

Screenshots use fictional people, reserved example addresses, simulated provider responses, and synthetic terminal output. They demonstrate the interface; sends, invitations, AI calls, and scheduled agent execution are not performed for screenshots. [Full gallery and reproduction commands](docs/FEATURES.md)

Credentials, mailbox databases, personal exports, private QA captures, cloud recovery keys, and signing keys are excluded from the repository. Android packages are distributed through [Releases](https://github.com/thencious/1a2o/releases).

See [LICENSE](LICENSE) for the applicable license and additional terms, and the source notices for vendored editors, fonts, and dependencies. Renaming the project does not replace those licenses.
