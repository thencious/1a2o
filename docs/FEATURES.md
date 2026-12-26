# 1a2o feature gallery

These screenshots use fictional people, reserved example email addresses, sample messages, and simulated service responses. They contain no live mailbox content, contact exports, credentials, or private recovery links. The QR code is a nonfunctional demonstration link.

The gallery renders the app's current components and styles in an isolated browser harness. Mail demonstrates the shared thread rows, label chips, split tabs, and message renderer composed into a sample reader. Agents uses the real panels and scheduler with clearly synthetic terminal output. Provider connections, sends, AI requests, and scheduled deliveries are mocked; the gallery is a visual demonstration, not a claim that those operations were performed.

[README feature guide](../README.md#explore-by-tab) | [Get started](GETTING-STARTED.md)

## Mail

The Mail tab builds on [Inbox Zero](https://github.com/elie222/inbox-zero). 
Gmail and Outlook in a combined inbox, account colors, category filters, compact thread rows, and a separate reading column. The reader includes recipient addresses, reply, forward, archive, and compose controls.

![Combined mail and split reader](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/mail.png)

A generated reply opens as an editable draft beneath the incoming email.

![An incoming workshop question and an editable auto-drafted email reply](illustrations/mail-autodraft-workspace.png)

## Messages

One conversation list across messaging networks, with app filters and Business, Casual, Notification, and Other labels. Conversations open beside the list on desktop. Supported actions such as reply, react, edit, recall, and forwarding depend on the underlying network and Beeper capabilities.

![Unified messaging](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/messages.png)

Run `/invite` after agreeing on a time. Review the guest, time zone and meeting details before sending.

![/invite turns an agreed time and guest address into a calendar invitation for review](illustrations/invite-workspace.png)


Run `/add` after an introduction. The result appears above the message box.

![/add captures the name, studio, email and phone number from an introduction](illustrations/add-workspace.png)


Here, `/draft Keep it casual. Say Thursday at 2 and ask who to look for.` puts an editable reply in the composer.

![/draft uses the conversation and tone instructions to prepare a pickup reply](illustrations/draft-workspace.png)

## Calendars

Google and Outlook calendars together in a month view, with distinct calendar colors and visible-calendar preferences. Open a date for the single-day timeline; use the plus button to create an event. Writable calendars support editing and drag-to-move or Alt-drag-to-copy.

![Unified monthly calendar](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/calendar.png)

![Single-day timeline](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/calendar-day.png)

## Tasks

Overdue, Urgent, Important, and Unimportant sections, due dates, work estimates, and Markdown details. Completed tasks have their own view. Task analysis, reminder delivery, and calendar creation require configured services; these captures show saved sample results.

![Task priorities and a Markdown checklist in the detail pane](illustrations/task-detail-workspace.png)

The analyzed task shows its deadline and 30-minute estimate in the detail pane.

![Tasks extracts a deadline and a 30-minute estimate from a natural-language reminder](illustrations/task-ai-workspace.png)

## Notes

Obsidian-style live Markdown notes with tables, callouts, math, syntax reveal, source mode, and links between notes. Includes search, manual ordering, creation/edit dates, date filters, and an Add to tasks action. Tasks can also be copied to Notes.

![Notes and Markdown editing](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/notes.png)

## Contacts

Contacts from email and supported messaging sources, including LinkedIn imports. Matching profiles can be combined while preserving their distinct email addresses, phone numbers, companies, and profile links. Network tags still find contacts with multiple profiles.

![Combined contact profiles](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/contacts.png)

![Manual contact combination](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/contacts-combine.png)

Ctrl-click contacts, right-click a selected row, and choose **Combine contacts**. Unique details and profile links are retained.

## Home

Home brings recent mail, messages, calendar, tasks and notes together. On a PC you can also keep an agent panel here. Open Chat from the Home header.

### Chat

An app-aware chat composer, model and thinking-level controls, account settings, attachments, and an Open in ChatGPT shortcut. The screenshot shows a draft prompt; no AI response was generated for the gallery.

![Chat controls](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/chat.png)

## Agents

Switch between CLI and Chat editors on the same conversation. The clock opens a panel’s schedule. **Agents → Scheduler** lets you review all queued prompts, edit their timing and model, or defer non-urgent work until the weekly reset approaches. The [Android Chat editor](PHONE-AGENTS.md) connects to existing PC sessions over an optional encrypted relay.

![Agent panels and scheduler with sample terminal output](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/agents.png)

## Tools

<a id="rules"></a>

### Automation

Mail, Messages, Calendars, Tasks, Notes, Agents and Contacts share the **Trigger → Prompt → Action** editor. An automation can start in one tab and act in another. Choose an event, typed text or a hotkey to trigger it.

![Messages in Automation](screenshots/rules.png)

### AI usage

Compare calls, tokens and provider-reported costs across OpenRouter, ChatGPT, Agents and voice services. Filter by provider or date, then inspect requests and local rate-limit blocks. All numbers are simulated. [AI actions and model choices](ai-actions.md)

![AI usage and history](screenshots/usage.png)

### Bulk Unsubscribe

All inboxes and All time by default, a mailbox selector, sender counts and read rates, suggested selections, and account-specific actions. History scanning fills gaps in the indexed sender list and resumes after interruption.

![Bulk Unsubscribe across inboxes](screenshots/bulk-unsubscribe.png)

## Settings and Android

### Tasks and Notes backup

Tasks and Notes save locally first, then sync encrypted content through the configured private cloud backend. Settings shows each workspace's sync state and offers a recovery-key download. The example shows Tasks synced and Notes waiting to retry; no recovery key is embedded in the screenshot or fixtures.

![Encrypted backup status and recovery-key download](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/cloud-sync.png)

### Android pairing

Pair a phone or tablet with an existing installation to reuse its accounts. Settings explains the host requirement, server address, one-time pairing link, expiry, and paired-device management. Agents has its own pairing code and can connect independently of the rest of the workspace.

![Android pairing settings with a nonfunctional sample QR](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/android-pairing.png)

### Narrow-screen examples

These are captures of the responsive web interface at a phone-sized viewport. They are not screenshots from an Android emulator.

| Messages | Tasks | Notes |
| --- | --- | --- |
| ![Phone-sized conversation](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/messages-mobile.png) | ![Phone-sized tasks](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/tasks-mobile.png) | ![Phone-sized notes](https://raw.githubusercontent.com/thencious/1a2o/71234e432c235f26a33d32663434b6f1c442953d/docs/screenshots/notes-mobile.png) |

## Reproduce the gallery

Install the repository dependencies and build the web app so its current generated CSS is available. The harness uses `.context/active-web-build.json` when present, otherwise `apps/web/.next`. It does not start or connect to a live backend.

```sh
node scripts/screenshots/capture.mjs
node scripts/screenshots/capture-tasks-notes.mjs
node scripts/screenshots/illustrate-ai.mjs task-detail task-ai
```

By default the harness launches headless Microsoft Edge. Set `SCREENSHOT_BROWSER=chrome` to use an installed Chrome channel. Pass feature names to the first command to capture a subset, for example `node scripts/screenshots/capture.mjs mail calendar messages`.

Browser requests are intercepted and external origins are blocked. Fixtures are committed under `scripts/screenshots/fixtures`. Do not replace them with production exports or copy private QA screenshots into this gallery.
