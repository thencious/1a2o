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
| Chat and Tools | The `assistant/` route hosts Chat. The `automation/`, `usage/` and cleanup routes host Tools. `utils/ai/assistant/tools/` owns Chat actions. Automation changes check the account, the last read revision and organization ownership. |
| Agents | The `agents/` route hosts the session picker, terminal and scheduler. `scripts/local-agents/` owns terminal processes and scheduled execution on the host. |
| Platforms | `apps/desktop` owns Electron integration. `apps/android` owns WebView pairing, notifications, file access and the offline asset cache. Windows startup, notifications, releases and local workers live in `scripts/local-openrouter/`. |

Paths starting with `utils/`, `hooks/` or `components/` are under `apps/web/`. Workspace route names above are under `apps/web/app/(app)/[emailAccountId]/`.

## What belongs in a shared layer

Start with the feature that owns the behavior. Extract a shared boundary when two consumers must agree on data, identity or timing. Keep the provider client and its credentials out of rendering code.

```text
Account session
  AppProviders
    SWRProvider                  one cache and account request per signed-in user
    WorkspaceRetentionProvider  mounted pages, active route, focus and scroll
    ChatProvider                 editor state and a separate command interface
  Workspace route
    list / selection / detail    stable row keys, derived indexes and local edits
    action or API                validate the owner, input and revision
    domain service               reconcile, query or write
      provider adapter           Gmail, Outlook, messaging, calendars, AI
      local storage              encrypted files or the mailbox database
  Background workers             queues, notifications and private sync
```

### Rendering and data ownership

- **Session and accounts** use the scoped SWR cache. Read accounts with `useAccounts` and invalidate from `useSWRConfig` inside the same provider. The mail engine keeps its cache through a failed refresh and restarts sync on a successful reconnect. Keep the provider keyed by user so two sessions cannot share live data.
- **Workspace retention** separates page registration, navigation and visible location. Read only the context a component needs. A list row should receive its own stable data and handlers. Never rescan the workspace for every keypress or send a complete transcript to components that only launch Chat.
- **Mail** builds its row index once in `mail/thread-list-behavior.ts`. Selection, keyboard navigation and neighbor warmup use that index. The warm path loads the latest received content ahead of an existing draft. The open reader can request the rest.
- **Replies** defer converting a provider draft into editable HTML until the composer opens. `compose/initial-compose-content.ts` preserves a local edit over the provider copy, including an intentionally cleared draft. Keep parsing and sanitizing inside the editor boundary.
- **Filter tabs** use `components/workspace/FilterTabs.tsx` for keyboard selection, context menus and drag ordering. The component measures movement between rows during a drag and respects reduced motion. Mail, Messages and Contacts share the interaction.
- **Messages and Contacts** share selection behavior and `components/workspace/CombineMenu.tsx`. The conversation list owns visibility observation. `ConversationTranscript` renders the history independently of the composer. Identify a message by its conversation and provider message ID. Use `useMessagingStatus` for connection state. The background runtime owns polling.
- **Chat** exposes `useChatCommands` for launchers in other workspaces. Only components showing live editor state need `useChat`. The account owns the transport, so editing a prompt does not recreate it.
- **Authentication** loads signup and mailbox-linking logic only on those flows. A session check should never initialize a provider to provision an account.
- **Provider routes** use `withEmailProvider` for owner-only access. `getProviderMailbox` selects the email, provider and credential fields together under the session user ID and mailbox ID. Only the provider factory receives the connection. Keep credentials out of request metadata, logs and the shared account cache. Read-only account and organization routes retain their separate permission and consent checks.
- **Calendar connections** pass the connection ID from the provider to event and availability requests. `utils/calendar/save-calendar-tokens.ts` limits credential refreshes to that mailbox, provider and connection. When an older caller lacks the ID the store requires one unambiguous match. A concurrent reconnect wins over an outdated refresh.
- **Drive attachments** use `utils/drive/connection.ts` for the credential selection. Refreshes share one request for one connection revision and condition every update on that same revision. A temporary service failure leaves the connection intact. Attachment automations consult the existing document index before loading a Drive SDK or requesting credentials.
- **Optional integrations** load on first use. `utils/messaging/chat-sdk/adapters.ts` initializes one registry, shares concurrent setup and permits a retry after failure. Only configured networks load their SDKs. `utils/queue/dispatch.ts` loads the selected transport. Keep these imports out of the synchronous workspace startup path.

### Mail storage

- `packages/mail-core` defines the provider changes, mailbox queries, queued operations and optimistic effects. Keep provider-specific version handling at ingestion. Never issue a send from a renderer or infer delivery from a refreshed list.
- `packages/mail-sqlite/src/store.ts` owns transactions, checkpoint checks and revision publication. `message-projection.ts` folds changes in provider order for each account and message. Confirmed writes, pending operations and the visible rows are committed together. A change that only touches read status does not require rebuilding contact suggestions or full-text search.
- The projection handles one bounded page at a time. A single column map supplies the stored and optimistic representations. SQLite copies confirmed rows directly when no pending operation affects them. For the others `deriveEffectiveMessage` applies unsettled effects in queue order. Never merge two accounts using a message ID alone.
- `message-search-index.ts` checks index availability and completeness inside the read transaction. Search falls back to substring matches when the optional index is missing. `contact-suggestions.ts` maintains counts and recency from the underlying interactions, including other spellings still supported by older messages.
- `driver.ts` owns the transaction queues, rollback and bounded prepared statements. Node and browser drivers adapt their SQLite bindings to this interface. A file-backed Node reader can use its own WAL connection. A browser or in-memory reader shares the writer's queue. Both hosts run the same driver contract.

### Local data and background jobs

- `utils/storage/encrypted-json.ts` owns per-user paths and encrypted JSON. Only a missing file yields an absent value. Reject malformed data and opt into legacy decoding only where older installations actually used it.
- `utils/storage/files.mjs` owns file revisions, atomic replacement and write ordering. Use `runInSequence` for an entire read-modify-write operation inside Next. For a file also edited by another process, use `withFileLock` alone. It queues local edits and takes the interprocess lock. Keep network requests outside the lock. On Windows only the affected filesystem operation is retried, so an edit is never replayed.
- `shareInFlight` joins identical simultaneous reads. `fileProjection` is for derived indexes with a known, bounded set of source files. It invalidates on replacement and expiry. The contact resolver can read cached names without pulling provider clients into a message request.
- `scripts/sync/workspace-sync.mjs` handles one encrypted document. The worker schedules both documents, persists status and maintains local history. The web editor, offline shell and sync worker use the same merge policy. See [Sync](SYNC.md).
- `scripts/local-openrouter/local.mjs` dispatches the Windows commands. `local-services.mjs` manages services, `service-process.mjs` verifies owners and worker inputs, `release-build.mjs` coordinates deployment, and `release-storage.mjs` owns packaging and retention. `web-runtime.mjs` starts the candidate. `web-drain.mjs` lets the previous server stop accepting requests while existing work finishes. See [Builds and performance](PERFORMANCE.md).

## AI requests

All four entry points in `utils/llms/index.ts` share the same provider metadata and tool protections. A feature supplies its label, account, prompt and permitted tools. Use the existing entry points so changes to usage limits, provider selection and data protections reach every feature.

| Module under `utils/llms/` | Responsibility |
| --- | --- |
| `generation-policy.ts` | Resolve feature overrides, trial and spend checks, model candidates and fallback eligibility. |
| `provider-options.ts` | Build provider settings, feature headers, cache breakpoints and trace fields. |
| `tool-bridge.ts` | Guard tool calls after cancellation, enforce output policy and bridge tools for CLI models. |
| `object-repair.ts` | Recover structured responses and record diagnostics without saving the prompt. |
| `generation-metrics.ts` | Count usage from a response and its steps, deduplicate request IDs and handle optional telemetry. |

Text and structured calls share one generation loop. Protect the prompt once, retry eligible provider failures, and record billable validation failures before retrying. Keep successful usage writes and model attribution outside the retry loop. Losing a local analytics write must never repeat a paid request. Chat and tool streams share model resolution, cancellation and completion handling.

## Automation across tabs

`utils/automation/workspace.ts` defines the automation schema, trigger context and destination actions. `action-catalog.ts` maps native mail operations and task policies to that schema. Both the Mail editor and the workspace editor render `automation/ActionPicker.tsx`. A trigger supplies context and a possible target. The destination owns the action list. Keep provider and feature checks in `mail-options.ts` so enabling an action makes it available from every trigger.

Preserve the same three steps for every tab.

1. **Trigger** supplies the item and eligible automations. Manual input and hotkeys use `manualSteps`. Automatic events use `planDelivery`. A timer is an action in one automation and a trigger in another. Each schedule records which automation activations have already seen it, independently of the rotating history.
2. **Prompt** optionally checks a condition, generates content or does both in order. `rule-priority.ts` combines batched and individual decisions in visible automation order. A pending decision holds only the results that depend on it.
3. **Action** uses the same ordered pipeline for every destination. `preview.ts` can resolve text results from the sample and marks dependencies that require live execution. The background runner rechecks eligibility before writes and publishes labels only for the current observation.

`RuleDestination.tsx` and the account-scoped targets route resolve missing context. The runner in `utils/automation/execute.ts` checks the action again and records a separate result for each step. Mail automations store cross-tab steps with the typed adapter in `mail-action.ts` and execute them through `mail-dispatch.ts`. In the other direction, `mail-execution.ts` loads the selected email from the owner's mailbox and uses the existing mail engine. The action never substitutes the trigger's unrelated item ID for a missing destination.

Task policy actions use the selected task's `rulePolicy` overrides. The editor and server share `public/open-todo-zero/task-analysis.mjs`. Keep editor dependencies in the Android offline manifest as well. `utils/automation/shared-actions.test.ts` exercises the full action catalog against each trigger tab, including validation and storage round trips.

## Data flows worth preserving

- **Reading mail.** Web and desktop supply account credentials and decode responses through the same mail protocol. Eight JSON mailbox-read endpoints enter through `utils/mail-api/mailbox-read.ts`. It validates the route account, protocol version, schema and account IDs in the payload before handing a typed request to the provider source. Individual routes own their result schema and operation-specific statuses. Writes, undo and streaming attachments have their own contracts.
- **Tagging new mail.** The local OpenRouter worker discovers arrivals from each account's saved checkpoint and enqueues durable jobs. A failed inbox scan has its own retry state even when there are zero queued messages. Discovery and classification have separate progress, quota and retry concerns.
- **Reporting a connection problem.** The user warnings endpoint returns the affected mailbox IDs and their reconnect links. The Accounts page and the shell subscribe to the same response. Features publish `WorkspaceAlert` with a stable ID for the condition, a description and any recovery actions. The triangle beside Settings and the inline Warnings panel above General preferences share `WorkspaceWarningDetails` in `components/workspace/WorkspaceAlerts.tsx`. The sidebar button opens a popover, so a new incident never moves the reader, list or editor. During a switch to Settings, a paused tab contributes only its text and a link back to the source tab. Its retry handlers stay with the live view. A live monitor takes priority over a paused report. The `attention` color token comes from the logo and applies to both the triangle and navigation dots. `utils/workspace/alert-store.ts` counts a shared incident once and keeps dismissed incidents available until every source recovers. A later occurrence draws attention again.
- **Opening a workspace.** A retained tab keeps its component state. The visible tab observes its document and embedded editors for focus and scroll. List selection changes reuse contact indexes. Message filters count a combined conversation once per network.
- **Saving an edit.** Tasks and Notes keep their existing device storage keys. `workspace-runtime.js` supplies the keys and the request/reply channel for embedded editors. `workspace-data.mjs` supplies the merge algorithm used by the editors and the worker. The cloud writer follows host availability. [Sync details and recovery](SYNC.md)
- **Pairing Android.** Android serves the same workspaces through its paired host and caches the editor files listed in `offline-assets.json`. Add a new offline editor dependency to both the template that uses it and that manifest. [Android guide](ANDROID.md)

## Build and regression checks

Use Node 24 and the pnpm version pinned in the root package. Run the following from the repository root after installing dependencies. The installed Windows app uses **Build 1a2o.cmd** to compile a candidate, probe it and switch the running web service. [Local setup](../LOCAL-SETUP.md)

| Check | Command |
| --- | --- |
| Provider emulators, mailbox catch-up, push and automations | `pnpm -F inbox-zero-ai test-integration --maxWorkers=2` |
| Mail wire protocol and route responses | `pnpm -F inbox-zero-ai exec vitest run app/api/mail/v1 utils/mail-api` |
| Workspace behavior, combined conversations and contacts | `pnpm -F inbox-zero-ai exec vitest run utils/workspace utils/messages utils/contacts utils/agents` |
| Mailbox persistence, replay, indexes and host compatibility | `pnpm -F @inboxzero/mail-sqlite exec vitest run` and `pnpm -F inbox-zero-ai exec vitest run utils/mail-engine` |
| Trigger and action combinations, timers, previews and retries | `pnpm -F inbox-zero-ai exec vitest run utils/automation automation/WorkflowTest.test.tsx SchedulerRules.test settings/ColdEmailSettings.test.tsx` |
| Chat automation changes | `pnpm -F inbox-zero-ai exec vitest run utils/ai/assistant/chat-rule-tools` |
| Generation, retry and usage accounting | `pnpm -F inbox-zero-ai exec vitest run utils/llms utils/ai-routing` |
| Web types including unit and integration fixtures | `pnpm -F inbox-zero-ai exec tsc -p tsconfig.json --noEmit` |
| Native desktop shell and bundled mailbox | `pnpm -F @inboxzero/desktop test` |
| Scheduling and timezones | `pnpm -F @inboxzero/scheduling test` |
| Launcher, packaging, queue retry and private sync | `node --test "scripts/local-openrouter/*.test.mjs" "scripts/sync/*.test.mjs"` |
| Editor autosave, stale refreshes and cloud writer ownership | `node scripts/sync/autosave-browser-test.mjs` |
| Offline Tasks and Notes after a build | `node scripts/editor/offline-browser-test.mjs .next-releases/<installed-build>` |
| UI using fictional accounts | `node scripts/screenshots/capture.mjs mail messages contacts calendar agents chat` |

Mail integration tests use a disposable Redis server and the app's HTTP adapter. The default runner starts a Redis 7 container on loopback and removes only the container it created. With the Windows tools from [Local setup](../LOCAL-SETUP.md), run the same tests without Docker from the repository root.

```powershell
$env:TEST_GARNET_EXE = (Resolve-Path ../tools/garnet/net10.0/GarnetServer.exe).Path
pnpm -F inbox-zero-ai test-integration --maxWorkers=2
```

Each mail suite gets a new port and credentials. The fixture owns the process and its temporary files. Never point a test that clears Redis at a running workspace.

For private visual checks, set `SCREENSHOT_OUTPUT_DIR` to a directory under `.context/qa/` before running the gallery. [Screenshot fixtures and commands](FEATURES.md)
