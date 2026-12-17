<p align="center"><img src="docs/branding/1a2o.png" width="128" alt="1a2o"></p>

# 1a2o

**Your mail, messages, calendar, tasks, notes, contacts, AI chat, and coding agents in one workspace.**

Turn a conversation into a calendar invite, a note into a task, or an email into an editable reply. 1a2o runs on your own host, with a desktop workspace and an Android companion. You choose which accounts to connect and [which AI handles each action](docs/ai-actions.md).

[Get started](docs/GETTING-STARTED.md) | [Explore by tab](#explore-by-tab) | [Performance](#performance) | [Android](docs/ANDROID.md) | [Screenshot gallery](docs/FEATURES.md) | [Backup and recovery](docs/SYNC.md) | [Architecture](docs/ARCHITECTURE.md) | [Releases](https://github.com/thencious/1a2o/releases)

![1a2o desktop workspace with the navigation sidebar, mail list and reading pane](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/mail.png)

## Performance

1a2o loads editors and account integrations as you need them. Mail keeps recent threads available during a refresh and skips repeated writes for unchanged messages. Editing a draft in Messages updates that conversation without rebuilding the rest of the list.

| Measured on one Windows PC | Before | After |
| --- | ---: | ---: |
| Generated web release | 335.5 MB | 94.8 MB |
| Server startup to first healthy response, median of three runs | 10.17 s | 2.34 s |
| Full build, validation and installation on an existing workspace | ~379 s | 72.6 s |

These runs used warm filesystem caches. Release size excludes shared assets, dependencies, caches and personal data. The earlier update time is an estimate. See [test conditions and results](docs/PERFORMANCE.md) for per-tab JavaScript sizes, mail storage, offline editors and the commands to repeat the measurements.

## Explore by tab

[Mail](#mail) | [Messages](#messages) | [Calendar](#calendar) | [Tasks](#tasks) | [Notes](#notes) | [Contacts](#contacts) | [Chat](#chat) | [Agents](#agents) | [Tools](#tools) | [Settings and Android](#settings-and-android)

Drag tabs to reorder them and drag panel dividers to resize the workspace. On desktop, press **Ctrl+B** or **⌘B** outside a rich text editor to toggle the sidebar. Refreshing restores the sidebar and the expanded or collapsed state of **Mail** and **Tools**.

## Mail

A Gmail and Outlook client built on [Inbox Zero](https://github.com/elie222/inbox-zero), expanded into 1a2o's Mail tab. This repository preserves that fork relationship and its license.

- All accounts by default, with individual mailbox views and account colors.
- Compact mail lists, cached recent mail and tag counts, and a separate reading column. When a thread has a draft, Mail loads the latest incoming message first and prepares the draft when you open the composer.
- AI classification, multi-label filters, category focus, and editable rules.
- Compose, drafts, reply, forward, attachments, scheduled sending, and reminders.
- Use **↑** and **↓** to move through mail. The list and reader both show the receiving address.
- Expand **Mail** for Sent items, Drafts, Archive and, when nonempty, Deleted items. The last known count keeps Deleted items visible while other tabs load. Click **Mail** to return to the inbox.
- On Windows, 1a2o checks incoming mail for each Gmail and Outlook account every two minutes. If reads keep failing for five minutes, a banner names the mailbox and Windows sends a notification, even while cached mail is visible.
- Use **Retry sync** in the banner to request a refresh and verify incoming mail. If authorization has expired, **Reconnect account** opens consent for the affected mailbox. The monitor also checks for changes to the Windows proxy after sustained failures.

![Mail: combined inbox and reading pane](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/mail.png)

A generated reply opens as an editable draft beneath the incoming email.

![An incoming workshop question and an editable auto-drafted email reply](docs/illustrations/mail-autodraft-workspace.png)

## Messages

One conversation list across linked messaging accounts, with the newest message from each conversation. Groups are included and Discord servers are excluded. During setup or in Messages settings, choose **Connect apps directly** to sign in to each network, or **Connect with Beeper** to use accounts managed by Beeper Desktop. You can use both in one inbox. Each conversation shows its connection in the header.

- Platform filters and Business, Casual, Notification, and Other rule labels.
- Ctrl-click selection and conversation combining, with optional contact combining.
- Combined histories retain platform colors. Choose the account used for the next message.
- Drag in files or paste images and review the attachments before sending. Outgoing bubbles appear immediately and update as delivery status changes.
- Preview links and play supported YouTube, Vimeo and Loom videos inside the conversation.
- Replies, mentions, editing, reactions, recall, forwarding, and read receipts **where the network exposes them**.
- `/draft` writes an editable reply from the current conversation. Add instructions after the command to guide the reply.
- `/later` opens a message scheduler for the selected chat. Include the message after the command or enter it in the scheduler. Choose a delay, pick a date and time, or type `MMDDHHMM`.
- Each chat can have multiple scheduled messages. Click a preview or time to edit it inline, or use the row controls to send now or cancel.
- `/invite` prepares a meeting from recent conversation context and contacts. `/add` extracts and combines contact information. Other slash requests can go to Chat with their location as context.

![Messages: conversation list and thread](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/messages.png)

[Message commands and meeting setup](MESSAGE-COMMANDS.md)

Run `/invite` after agreeing on a time. Review the guest, time zone and meeting details before sending.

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
- Calendar creation for explicit events/deadlines, including date-only all-day items and duplicate-event review.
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

## Chat

- An in-app assistant with access to application data and tools across workspaces.
- Sign in to ChatGPT or use OpenRouter. Choosing a model for Chat leaves other AI actions unchanged.
- Model and thinking-level controls beside the input, with account controls tucked away.
- Shift+Up/Down changes thinking level; Ctrl+Shift+Up/Down changes model.
- Attachments, contextual slash requests, and an **Open in ChatGPT** shortcut.

![Chat: model controls and contextual assistant](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/chat.png)

## Agents

Desktop coding-agent sessions with live CLI output and native terminal input.

- Open a new chat or resume an existing conversation from the conversation picker.
- Open up to four panels per row. Drag a title to reorder panels, click it to focus the session or double-click it to expand.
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

The Agents tab requires a desktop host and is unavailable on Android.

![Agents: terminal panels and scheduler](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/agents.png)

## Tools

### Rules

Open **Tools → Rules** and choose the tab where the rule starts. Mail, Messages, Calendars, Tasks, Notes, Agents and Contacts each show one list. Choose **Add Rule** or click a row to edit it.

1. **Trigger** — Choose an event such as a new email, message, task or note. You can also choose **Typed text** or **Hotkey**. Triggers are scoped to the chosen tab. The editor flags duplicate triggers, ambiguous phrases, the standalone `/` menu and reserved shortcuts.
2. **Prompt** — For a workspace rule, use **Match with AI** to decide whether to proceed or **Write with AI** to fill `{title}` and `{text}`. Leaving this field blank skips the extra AI step. Actions that already use a prompt, such as drafting a reply, show their own instructions here.
3. **Action** — All seven tabs share one menu. Choose a destination tab on the left, then an action on the right. If the trigger supplies the right item, you can use it directly. Otherwise, choose the specific email, conversation, event, task, note or agent to work with. Available integrations depend on your connected accounts and enabled features.

For example, a new **Note** can create a follow-up in **Tasks** and prepare a draft in a selected **Messages** conversation. You can also use **Contacts** to trigger a label on a selected calendar event, or use **Messages** to star an email in **Mail**. Review the destination before approving actions that send information or delete mail. A single conversation command opens in place. When it runs alongside other actions, look in the destination for any draft or invitation awaiting review.

To use a text trigger, type it and press **Enter**. A phrase can be as short as `!!` or as specific as `quick reply`. Enable **Allow additional text after a space** to pass along instructions. Press **Ctrl + ;** to find and run a rule from the active tab, including from the Agents terminal. Pasting a message keeps it literal.

To run **Business conversations** on demand, open the rule, change **New message** to **Hotkey**, record a shortcut and save. The shortcut checks the saved prompt against the current conversation. Clear the prompt if you want the shortcut to apply the label every time. Changing the trigger replaces the old one. Switching back to **New message** with the matching prompt restores the rule’s place in the automatic classification order.

- In **Messages**, edit or disable `/add`, `/invite`, `/draft` and `/later` alongside your label rules. Change a trigger, instructions, conversation length or scheduling defaults, or restore the original with **Reset command**.
- In **Calendars**, prepare notes before a meeting or create a follow-up afterward. In **Notes**, turn new unchecked Markdown items into tasks. **Tasks** lists AI instructions, deadlines, calendar behavior and alerts alongside event rules.
- In **Agents**, choose a conversation and the tabs to share as context. Draft a command for review or explicitly allow a command to run. Agent completion and input requests can trigger other actions without starting another agent turn.
- In **Contacts**, use new or updated records to create follow-ups or draft introductions. Email and message drafts remain available for review. Calendar proposals open in the event editor.

The event preview in **Test** uses sample input without executing actions. **History** shows results and failures. The local desktop service checks for new activity while it runs. Mailbox rules and AI classification keep their existing controls and schedules.

![Tools: rules](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/rules.png)

### AI usage

In **Tools → Usage**, choose **Calls**, **Tokens**, or **Reported cost** to compare OpenRouter Free, selected OpenRouter models, ChatGPT, Agents, and voice services. Select an AI type to filter the chart, features, models, recent requests, and saved history. The hourly view uses the selected UTC day. Seven-day and 30-day charts end on that day. Click a day to inspect it.

A retry counts as another request. Local blocks are listed separately. Linked Codex conversations can use several model steps per turn, and voice sessions count when they start. Current OpenRouter limits and available Codex account snapshots stay separate from historical totals.

Costs use provider-reported charges. A dash means data was unavailable. Subscription fees and price estimates are excluded. The local usage database records counts, model and feature names, timing, and outcomes without storing prompts or replies. Earlier OpenRouter records are retained even when prices and token counts are missing.

![AI usage by provider and feature with example data](docs/screenshots/usage.png)

### Cleanup

Bulk unsubscribe defaults to all inboxes and all time, with a mailbox selector, sender counts, read rates, and resumable history scanning. Additional cleanup and integration tools live here rather than adding more main tabs.

![Tools: bulk unsubscribe](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/bulk-unsubscribe.png)

## Settings and Android

Open **Settings** from the sidebar. Use the tabs across the top to configure accounts, choose a calendar view, set the default agent editor or manage shared Tasks & Notes preferences.

Under **Settings → AI actions**, choose OpenRouter Free, a specific OpenRouter model, a signed-in ChatGPT model or Agents for each supported text action. For example, keep mail classification on OpenRouter Free and use ChatGPT for message drafts. The selector beside a section heading changes the entire section, including actions hidden by search.

Choosing **Agents** opens a new panel for each AI request. A multi-step action can open several panels. Voice features use separate audio services. See the [full action and provider list](docs/ai-actions.md) and track requests in [Tools → Usage](#ai-usage).

- Connected accounts, calendar permissions and visibility, default calendar/meeting service, AI accounts, devices, and cloud recovery settings.
- Windows startup/background operation, notifications that open the appropriate workspace, attention dots, and taskbar attention.
- On Windows, update progress appears at the bottom right. The current app stays available while the new version builds and passes its startup checks. The installer keeps the previous web release for rollback.
- Pair Android with a one-time code/QR instead of signing into every provider again.
- Android shares the backend's accounts and data, supports files/media and optional background notifications, and retains local Tasks/Notes copies.

![Settings: encrypted sync and recovery](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/cloud-sync.png)
![Settings: Android pairing](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/android-pairing.png)

[Android installation and limitations](docs/ANDROID.md) | [Private sync and recovery](docs/SYNC.md)

## Install and connect

Start with [Getting started](docs/GETTING-STARTED.md), then follow the [local server guide](LOCAL-SETUP.md). The backend runs on your Windows computer or a self-hosted server. Provider OAuth apps and API keys are supplied by the installer; credentials are not included here.

Mail, messaging, calendars, agents, and AI need their configured services. Independent messaging runs on the backend host. Windows x64 prepares the selected connector on demand with Git, Python 3.11+ and the local Node installation. The host must be running for live messages. Networks control which history and actions are available. Beeper Desktop is used only for a previously connected Beeper inbox. Android needs a reachable backend for live provider operations; Tasks and Notes retain local copies and can sync with the configured private cloud independently.

Tasks and Notes save locally. The host worker syncs to the private cloud while it is healthy. Paired clients can sync directly when the host is unavailable. Revision checks and recovery history protect concurrent edits. [Sync and recovery](docs/SYNC.md)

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
| A tab, its tools or navigation | [Workspace navigation](apps/web/utils/workspace/navigation.ts) |
| Shared filter controls, label chips or list selection | [Workspace components](apps/web/components/workspace) and [selection hook](apps/web/hooks/useListSelection.ts) |
| Mail syncing, search or attachments | [Mail protocol](packages/mail-core), [SQLite store](packages/mail-sqlite) and [server adapter](apps/web/utils/mail-api) |
| Contacts, chat histories or message commands | [Contacts](apps/web/utils/contacts), [Messages](apps/web/utils/messages) and [messaging adapters](apps/web/utils/beeper) |
| Tasks and Notes across web and offline clients | [Editor assets](apps/web/public/open-todo-zero), [host services](apps/web/utils/todo) and [sync worker](scripts/sync/workspace-sync.mjs) |
| Calendars, bookings or AI assistant rules | [Calendar](apps/web/utils/calendar), [scheduling](packages/scheduling) and [assistant tools](apps/web/utils/ai/assistant) |
| AI provider selection, retries or usage tracking | [Model requests](apps/web/utils/llms), [action routing](apps/web/utils/ai-routing) and [OpenRouter gateway](scripts/local-openrouter/gateway.mjs) |
| Windows updates and performance tests | [Release builder](scripts/local-openrouter/release-build.mjs), [package storage](scripts/local-openrouter/release-storage.mjs) and [benchmarks](scripts/performance) |

The [architecture guide](docs/ARCHITECTURE.md) maps the remaining services, explains how data crosses process boundaries, and lists build and regression commands.

## Screenshots, source, and licenses

Screenshots use fictional people, reserved example addresses, simulated provider responses, and synthetic terminal output. They demonstrate the interface; sends, invitations, AI calls, and scheduled agent execution are not performed for screenshots. [Full gallery and reproduction commands](docs/FEATURES.md)

Credentials, mailbox databases, personal exports, private QA captures, cloud recovery keys, and signing keys are excluded from the repository. Android packages are distributed through [Releases](https://github.com/thencious/1a2o/releases).

See [LICENSE](LICENSE) for the applicable license and additional terms, and the source notices for vendored editors, fonts, and dependencies. Renaming the project does not replace those licenses.
