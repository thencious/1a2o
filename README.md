<p align="center"><img src="docs/branding/1a2o.png" width="128" alt="1a2o"></p>

# 1a2o

**Your mail, messages, calendar, tasks, notes, contacts, AI chat, and coding agents in one workspace.**

1a2o brings communication and planning together in a dark desktop workspace, with an Android companion. OpenRouter powers background classification and task analysis. Chat can use OpenRouter or a separate ChatGPT sign-in. You choose which accounts and services to connect.

[Get started](docs/GETTING-STARTED.md) | [Android](docs/ANDROID.md) | [Screenshot gallery](docs/FEATURES.md) | [Backup and recovery](docs/SYNC.md) | [Architecture](docs/ARCHITECTURE.md) | [Releases](https://github.com/thencious/1a2o/releases)

![1a2o desktop workspace with the navigation sidebar, mail list and reading pane](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/mail.png)

## Explore by tab

[Mail](#mail) | [Messages](#messages) | [Calendar](#calendar) | [Tasks](#tasks) | [Notes](#notes) | [Contacts](#contacts) | [Chat](#chat) | [Agents](#agents) | [Tools](#tools) | [Settings and Android](#settings-and-android)

Tabs can be dragged into your preferred order. Resizable panels, retained workspace state, dark account/platform colors, and keyboard navigation connect the different parts of the app.

## Mail

A Gmail and Outlook client built on [Inbox Zero](https://github.com/elie222/inbox-zero), expanded into 1a2o's Mail tab. This repository preserves that fork relationship and its license.

- All accounts by default, with individual mailbox views and account colors.
- Compact mail lists, cached recent mail and tag counts, and a separate reading column.
- AI classification, multi-label filters, category focus, and editable rules.
- Compose, drafts, reply, forward, attachments, scheduled sending, and reminders.
- Up/down navigation, recipient addresses in the list and reader, Sent, Drafts, Archive, Spam, and Trash views.
- On Windows, 1a2o checks incoming mail for each Gmail and Outlook account every two minutes. If reads keep failing for five minutes, a banner names the mailbox and Windows sends a notification, even while cached mail is visible.
- Use **Retry sync** in the banner to request a refresh and verify incoming mail. If authorization has expired, **Reconnect account** opens consent for the affected mailbox. The monitor also checks for changes to the Windows proxy after sustained failures.

![Mail: combined inbox and reading pane](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/mail.png)

A generated reply opens as an editable draft beneath the incoming email.

![An incoming workshop question and an editable auto-drafted email reply](docs/illustrations/mail-autodraft-workspace.png)

## Messages

One conversation list across linked messaging accounts, with the newest message from each conversation. Groups are included and Discord servers are excluded. During setup or in Messages settings, choose **Connect apps directly** to sign in to each network, or **Connect with Beeper** to use accounts managed by Beeper Desktop. You can use both in one inbox. Each conversation shows its connection in the header.

- Platform filters and Business, Casual, Notification, and Other rule labels.
- Ctrl-click selection and conversation combining, with optional contact combining.
- Combined histories retain platform colors; choose the account used for the next message.
- Immediate outgoing bubbles, delivery status, queued pasted images with removable thumbnails, media viewing, and link previews.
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

- Google and Outlook calendars together in a monthly view, with cached events across restarts.
- Click a date for an editable single-day timeline; use its **+** control to create an event.
- Drag to move events and Alt-drag to copy, with protection against copying into the original position.
- Distinct colors for visible calendars, persistent visibility/archive choices, and a default calendar.
- Provider-supported event editing, attendee invitations, and Google Meet or a configured Zoom meeting link.

Calendar permissions still apply: read-only originals remain read-only, while an editable copy can be created in a writable calendar.

![Calendar: unified month](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/calendar.png)
![Calendar: single-day timeline](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/calendar-day.png)

## Tasks

- Quick task entry, Overdue, Urgent, Important, and Unimportant sections, and a separate Completed view.
- Natural-language deadline and work-estimate analysis through OpenRouter, plus manual overrides.
- Due dates, priority and effort controls, checkboxes, and resizable sections and detail panels.
- Live Markdown details, undo/redo, and **Add to Notes**.
- Calendar creation for explicit events/deadlines, including date-only all-day items and duplicate-event review.
- Configured phone reminders, Windows notifications, and attention indicators.

![Tasks: priority sections and detail editor](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/tasks.png)

The analyzed task shows its deadline and 30-minute estimate in the detail pane.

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
- OpenRouter or optional ChatGPT sign-in; the ChatGPT account is separate from background OpenRouter automation.
- Model and thinking-level controls beside the input, with account controls tucked away.
- Shift+Up/Down changes thinking level; Ctrl+Shift+Up/Down changes model.
- Attachments, contextual slash requests, and an **Open in ChatGPT** shortcut.

![Chat: model controls and contextual assistant](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/chat.png)

## Agents

Desktop coding-agent sessions with live CLI output and native terminal input.

- Open a new chat or resume an existing conversation from the conversation picker.
- Up to four columns; additional sessions use a second row. Drag titles to reorder panels.
- Preserve CLI shortcuts and terminal interactions.
- Collapsed controls by default; expand the timer to configure a schedule.
- Multiple individually cancellable scheduled calls, with an additional call defaulting to an hour later. Enter schedules rather than sending immediately.
- Windows notifications and attention indicators when supported agent events require a response or report completion.

Agents requires the local desktop host and is omitted from Android.

![Agents: terminal panels and scheduler](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/agents.png)

## Tools

### Rules

Separate Mail, Messages, Calendar, and Tasks areas, with rule creation, labels, history, and testing controls. Message classification runs for new conversations and relevant changes; unchanged conversations are not repeatedly classified.

![Tools: rules](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/rules.png)

### AI usage

Daily feature breakdowns, hourly graphs, a date selector with previous/next navigation, retained history, and request/error details.

![Tools: AI usage and history](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/usage.png)

### Cleanup

Bulk unsubscribe defaults to all inboxes and all time, with a mailbox selector, sender counts, read rates, and resumable history scanning. Additional cleanup and integration tools live here rather than adding more main tabs.

![Tools: bulk unsubscribe](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/bulk-unsubscribe.png)

## Settings and Android

- Connected accounts, calendar permissions and visibility, default calendar/meeting service, AI accounts, devices, and cloud recovery settings.
- Windows startup/background operation, notifications that open the appropriate workspace, attention dots, and taskbar attention.
- Updates show progress at the bottom right and install after validation.
- Pair Android with a one-time code/QR instead of signing into every provider again.
- Android shares the backend's accounts and data, supports files/media and optional background notifications, and retains local Tasks/Notes copies.

![Settings: encrypted sync and recovery](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/cloud-sync.png)
![Settings: Android pairing](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/android-pairing.png)

[Android installation and limitations](docs/ANDROID.md) | [Private sync and recovery](docs/SYNC.md)

## Install and connect

Start with [Getting started](docs/GETTING-STARTED.md), then follow the [local server guide](LOCAL-SETUP.md). The backend runs on your Windows computer or a self-hosted server. Provider OAuth apps and API keys are supplied by the installer; credentials are not included here.

Mail, messaging, calendars, agents, and AI need their configured services. Independent messaging runs on the backend host. Windows x64 prepares the selected connector on demand with Git, Python 3.11+ and the local Node installation. The host must be running for live messages. Networks control which history and actions are available. Beeper Desktop is used only for a previously connected Beeper inbox. Android needs a reachable backend for live provider operations; Tasks and Notes retain local copies and can sync with the configured private cloud independently.

Tasks and Notes save locally. The host worker syncs to the private cloud while it is healthy. Paired clients can sync directly when the host is unavailable. Revision checks and recovery history protect concurrent edits. [Sync and recovery](docs/SYNC.md)

## OpenRouter usage

The optional gateway persists request counters and cooldowns and resets daily quotas at **00:00 UTC**. Set limits to your actual provider allowance. The default configuration is conservative; adding credits does not remove model-specific rate limits.

The configured existing-mail classifier uses batches of up to ten emails, an old-mail budget of 500 calls/day, and reserved capacity for new mail and interactive work. Tools | Usage shows where recorded calls were spent, including failures. AI features send selected content to the configured provider.

## Working on 1a2o

Start in the workspace's route under `apps/web/app/(app)/[emailAccountId]/`. Browser, Windows and Android share the web interface. The desktop and Android projects own their platform integrations.

| When changing | Start here |
| --- | --- |
| A tab, its tools or navigation | [Workspace navigation](apps/web/utils/workspace/navigation.ts) |
| Shared filter controls, label chips or list selection | [Workspace components](apps/web/components/workspace) and [selection hook](apps/web/hooks/useListSelection.ts) |
| Mail syncing, search or attachments | [Mail protocol](packages/mail-core) and [server adapter](apps/web/utils/mail-api) |
| Contacts, chat histories or message commands | [Contacts](apps/web/utils/contacts), [Messages](apps/web/utils/messages) and [messaging adapters](apps/web/utils/beeper) |
| Tasks and Notes across web and offline clients | [Editor assets](apps/web/public/open-todo-zero) and [host services](apps/web/utils/todo) |
| Calendars, bookings or AI assistant rules | [Calendar](apps/web/utils/calendar), [scheduling](packages/scheduling) and [assistant tools](apps/web/utils/ai/assistant) |

The [architecture guide](docs/ARCHITECTURE.md) maps the remaining services, explains how data crosses process boundaries, and lists build and regression commands.

## Screenshots, source, and licenses

Screenshots use fictional people, reserved example addresses, simulated provider responses, and synthetic terminal output. They demonstrate the interface; sends, invitations, AI calls, and scheduled agent execution are not performed for screenshots. [Full gallery and reproduction commands](docs/FEATURES.md)

Credentials, mailbox databases, personal exports, private QA captures, cloud recovery keys, and signing keys are excluded from the repository. Android packages are distributed through [Releases](https://github.com/thencious/1a2o/releases).

See [LICENSE](LICENSE) for the applicable license and additional terms, and the source notices for vendored editors, fonts, and dependencies. Renaming the project does not replace those licenses.
