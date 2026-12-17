# How 1a2o fits together

The account route selects a workspace. The workspace renders provider-neutral data and calls authenticated server actions or an API route. Provider adapters translate those requests for Gmail, Outlook, messaging networks and calendars. Background services own work that must survive closing the window.

## Finding the owner

| Area | Entry point and responsibility |
| --- | --- |
| App shell | `apps/web/hooks/useAppNavigation.ts` reads account state and feature flags. `utils/workspace/navigation.ts` resolves destinations. `components/WorkspaceRetention.tsx` retains mounted views and restores focus and scroll when a user returns. |
| Shared UI | `apps/web/components/workspace/` owns filter tabs and label chips. `hooks/useListSelection.ts` owns additive and context-menu selection for Messages and Contacts. Sidebar tabs and Agent panels share ordering in `utils/workspace/item-order.ts`. |
| Mail | The `mail/` route owns the reader and list. `packages/mail-core` defines the wire protocol, `mail-react` the React bindings, `mail-sqlite` persistence, and `mail-ui` presentation. `utils/mail-engine/` and the desktop mail engine supply their own authenticated transports. |
| Messages | The `messages/` route has separate list, thread and connection settings components. `utils/messages/` owns groups, scheduling, commands and list counts. `utils/beeper/` and `utils/native-messages/` connect managed and direct networks. Capability flags determine which actions the thread offers. |
| Contacts | `utils/contacts/merge.ts` combines profiles while retaining source IDs. `directory.ts` loads the sources on the server. `directory-index.ts` builds the search, network counts and source lookup from that result. The list and detail views consume the same identities. |
| Calendars and meetings | The `calendars/` route displays events and booking settings. `utils/calendar/` integrates providers, `utils/booking/` handles bookings, and `packages/scheduling` computes availability and timezone offsets. Booking email templates live in `packages/transactional-email/emails/`. |
| Tasks and Notes | The `todo/` and `notes/` routes use the same authenticated frame host. The two editors, their shared runtime, and the offline shell live in `apps/web/public/open-todo-zero/`. Editor source and styling live in `utils/notes-editor/`. |
| Chat and Tools | The `assistant/` route hosts Chat. The `automation/`, `usage/` and cleanup routes host Tools. `utils/ai/assistant/tools/` owns Chat actions. Rule changes check the account, the last read revision and organization ownership. |
| Agents | The `agents/` route hosts the session picker, terminal and scheduler. `scripts/local-agents/` owns terminal processes and scheduled execution on the host. |
| Platforms | `apps/desktop` owns Electron integration. `apps/android` owns WebView pairing, notifications, file access and the offline asset cache. Windows startup, notifications, releases and local workers live in `scripts/local-openrouter/`. |

Paths starting with `utils/`, `hooks/` or `components/` are under `apps/web/`. Workspace route names above are under `apps/web/app/(app)/[emailAccountId]/`.

## Rules across tabs

`utils/automation/workspace.ts` defines the rule schema, trigger context and destination actions. `action-catalog.ts` maps native mail operations and task policies to that schema. Both the Mail editor and the workspace editor render `automation/ActionPicker.tsx`. A trigger supplies context and a possible target. The destination owns the action list. Keep provider and feature checks in `mail-options.ts` so enabling an action makes it available from every trigger.

`RuleDestination.tsx` and the account-scoped targets route resolve missing context. The runner in `utils/automation/execute.ts` checks the action again and records a separate result for each step. Mail rules store cross-tab steps with the typed adapter in `mail-action.ts` and execute them through `mail-dispatch.ts`. In the other direction, `mail-execution.ts` loads the selected email from the owner's mailbox and uses the existing mail engine. The action never substitutes the trigger's unrelated item ID for a missing destination.

Task policy actions use the selected task's `rulePolicy` overrides. The editor and server share `public/open-todo-zero/task-analysis.mjs`. Keep editor dependencies in the Android offline manifest as well. `utils/automation/shared-actions.test.ts` exercises the full action catalog against each trigger tab, including validation and storage round trips.

## Data flows worth preserving

- **Reading mail.** Web and desktop supply account credentials and decode responses through the same mail protocol. Eight JSON mailbox-read endpoints enter through `utils/mail-api/mailbox-read.ts`. It validates the route account, protocol version, schema and account IDs in the payload before handing a typed request to the provider source. Individual routes own their result schema and operation-specific statuses. Writes, undo and streaming attachments have their own contracts.
- **Tagging new mail.** The local OpenRouter worker discovers arrivals from each account's saved checkpoint and enqueues durable jobs. A failed inbox scan has its own retry state even when there are zero queued messages. Discovery and classification have separate progress, quota and retry concerns.
- **Reporting a connection problem.** The user warnings endpoint returns the affected mailbox IDs and their reconnect links. The Accounts page and the shell subscribe to the same response. Features publish alerts through `AppAlertBanner` with an ID for the underlying condition. The shell's `AppBannerOutlet` groups active alerts into one dismissible row.
- **Opening a workspace.** A retained tab keeps its component state. The visible tab observes its document and embedded editors for focus and scroll. List selection changes reuse contact indexes. Message filters count a combined conversation once per network.
- **Saving an edit.** Tasks and Notes keep their existing device storage keys. `workspace-runtime.js` supplies the keys and the request/reply channel for embedded editors. `workspace-data.mjs` supplies the merge algorithm used by the editors and the worker. The cloud writer follows host availability. [Sync details and recovery](SYNC.md)
- **Pairing Android.** Android serves the same workspaces through its paired host and caches the editor files listed in `offline-assets.json`. Add a new offline editor dependency to both the template that uses it and that manifest. [Android guide](ANDROID.md)

## Build and regression checks

Use Node 24 and the pnpm version pinned in the root package. Run the following from the repository root after installing dependencies. The installed Windows app uses **Build 1a2o.cmd** to compile a candidate, probe it and switch the running web service. [Local setup](../LOCAL-SETUP.md)

| Check | Command |
| --- | --- |
| Mail wire protocol and route responses | `pnpm -F inbox-zero-ai exec vitest run app/api/mail/v1 utils/mail-api` |
| Workspace behavior, combined conversations and contacts | `pnpm -F inbox-zero-ai exec vitest run utils/workspace utils/messages utils/contacts utils/agents` |
| Chat rule changes | `pnpm -F inbox-zero-ai exec vitest run utils/ai/assistant/chat-rule-tools` |
| Native desktop shell and bundled mailbox | `pnpm -F @inboxzero/desktop test` |
| Scheduling and timezones | `pnpm -F @inboxzero/scheduling test` |
| Queue retry and cloud merge | `node --test scripts/local-openrouter/queue.test.mjs scripts/sync/core.test.mjs` |
| Editor autosave, stale refreshes and cloud writer ownership | `node scripts/sync/autosave-browser-test.mjs` |
| UI using fictional accounts | `node scripts/screenshots/capture.mjs mail messages contacts calendar agents chat` |

For private visual checks, set `SCREENSHOT_OUTPUT_DIR` to a directory under `.context/qa/` before running the gallery. [Screenshot fixtures and commands](FEATURES.md)
