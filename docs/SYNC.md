# Private Tasks and Notes sync

Tasks and Notes save locally first. While the host is available, it writes encrypted snapshots atomically and its sync worker uploads new revisions to the private Cloudflare Worker/D1 service. If the host is unavailable, a paired browser or Android client with internet access can upload edits directly. The active writer retries failed requests. The local copy survives closing the editor.

## How the desktop worker catches up

The local service watches for atomic file saves and subscribes to a private WebSocket. A committed change sends a document ID and revision to the devices authorized for that document. The service pulls only the changed workspace. The connection carries no task or note text. The PC relays revision changes to its signed-in editors through a local event stream.

Startup, reconnection and a 30-minute safety check reconcile both workspaces. When the revision already matches, the service skips downloading the encrypted content. A continuously connected idle host schedules 96 document checks per 24 hours, plus initial checks, reconnections and retries. The 45-second connection heartbeat uses a Durable Object automatic response and does not read the database. The 15-second PC heartbeat is a local file update. A filesystem check catches saves if Windows misses a file notification. The service uses the Windows proxy settings and bypasses the proxy for loopback traffic.

A single worker owns the installation lock. It pulls and authenticates the encrypted snapshot, reads the latest local snapshot under the editor lock, and merges against the last shared revision. Uploads use the remote parent revision. A conflicting parent triggers reconciliation on the next check. A change made during upload stays pending. Unchanged revisions do not rewrite the encrypted baseline.

`.context/sync/status.json` records the last checks, successful revisions and failures for Tasks and Notes. A pending flag means the server copy has not yet been confirmed. Keep working locally and check connectivity before attempting recovery. Never publish the contents of the private sync directory.

## Storage and recovery

- Browser/Android local storage retains all task and note records, unsent changes, their last acknowledged revision, and the merge baseline.
- The host stores encrypted current snapshots and encrypted revision history under `.context/todo/`.
- Cloud content is compressed and then encrypted with a separate AES-256-GCM recovery key **before** uploading. Large encrypted snapshots are split into database chunks below the provider's row-size limit. The service only sees opaque document IDs, encrypted snapshots and revision metadata.
- The cloud API requires a high-entropy bearer secret. The master secret stays on the host. Each paired session gets a separate durable device capability limited to its own Tasks and Notes documents; Disconnect revokes that capability immediately, including while the host app is closed. Already downloaded local copies remain local. No keys, user data, recovery bundles or deployment-specific identifiers belong in Git.
- A compare-and-swap revision prevents an older device from replacing newer cloud data. Retried uploads are idempotent.
- Independent field changes merge. When both devices edit the same field, the newer record is retained and the other edit is retained in the record's recovery history. Deletion wins for the original ID; simultaneous edited content is retained under a new recovery ID rather than resurrecting the original.
- Cloud and local history retain the latest 100 revisions per workspace plus one revision per day for the last 30 days. Current snapshots and recovered edit records are never removed by history retention. This is a recovery mechanism in addition to synchronization.

A private recovery bundle is stored in `.context/sync/recovery.json`. **Copy it to a separate secure location.** It contains the cloud access token, encryption key and document namespace needed after losing the original host. Losing both the host and this key makes the encrypted cloud contents unrecoverable. Never post the bundle, email it to strangers, or commit it.

## Offline behavior

`/open-todo-zero/offline.html` opens the same Tasks and Notes editors using permanent local copies. The Android companion pins the static assets listed by `offline-assets.json` to app-private files, and uses this shell when the host is unavailable. Both datasets hydrate after pairing, even before their tabs are visited. Offline edits set durable dirty markers. If internet access is available, the client encrypts and uploads them directly even when the host is off; otherwise it retries after reconnecting. Closing and reopening retains local records, the acknowledged cloud baseline, and pending edits.

AI, calendar writes and provider operations need the connected host. Offline editing does not pretend these operations succeeded. Android must have paired and downloaded its offline assets at least once. Clearing Android app data/browser storage or uninstalling removes that device's local copy; use the encrypted host/cloud backup to recover.

## Run your own private service

1. Install Wrangler and sign in to your Cloudflare account.
2. Create a separate D1 database: `wrangler d1 create onea2o-private-sync`.
3. Copy `apps/sync-worker/wrangler.example.jsonc` to a **private**, ignored configuration file, fill in your database ID, and set its `main` path relative to that file.
4. Run `wrangler d1 execute onea2o-private-sync --remote --file apps/sync-worker/schema.sql --config <private-config>`.
5. Create a random 32-byte bearer secret and set it using `wrangler secret put SYNC_TOKEN --config <private-config>`. Never put secrets directly into a command argument or source file.
6. For a hosted HTTPS app, configure `vars.CLIENT_ORIGINS` with its exact origin (or comma-separated exact origins). Loopback origins used by the desktop and native Android transport are accepted automatically; arbitrary web origins are rejected. Deploy with `wrangler deploy --config <private-config>`.
7. Use `node scripts/sync/configure.mjs --url https://your-worker.workers.dev` to generate an independent content key and configure your host. This command reads the bearer secret securely from standard input and writes an encrypted runtime configuration plus a private recovery bundle.
8. Run `node scripts/sync/worker.mjs --once` to perform the initial backup. The local launcher starts the long-running worker whenever encrypted sync configuration exists.

The setup command detects live updates through the service health endpoint. Deploy the Worker with the Durable Object binding and SQLite migration in the example. The backup section in Settings shows **Live sync connected** when the subscription is healthy. Older deployments retain **Periodic sync** with a 15-second interval. To upgrade an existing deployment in place, deploy the new entry point and bindings, then re-run the recovery command using its current private bundle.

Browser clients group rapid edits over 500 ms. The confirmation “Saved on device and in private cloud” applies only to the acknowledged snapshot. Direct Android uploads and host saves have separate baselines, so a returning host can reconcile concurrent edits. Network failures leave local copies intact and retry automatically.

To recover on a replacement host, run `node scripts/sync/configure.mjs --recovery <private-bundle>` with that host's normal local encryption configuration, then start the sync worker. A missing local document is restored from the decrypted cloud head. Existing local documents are merged rather than overwritten. Keep the recovery bundle after restoring.

## Move a private installation to a different Cloudflare account

This process needs the working host configuration, the previous private Wrangler configuration in `.context/sync/wrangler.json`, and access to the new account. The original service provides the encrypted export through the app's existing authorization. The old dashboard login is only needed to administer the old deployment.

1. Open 1a2o on paired devices so pending edits reach the old service. Sign into Wrangler on the destination account, preferably using a separate `XDG_CONFIG_HOME`. Set `WRANGLER_CLI` to the installed Wrangler JavaScript entry point and `CLOUDFLARE_ACCOUNT_ID` to the new account ID. Wrangler needs account and user read access, plus Workers Scripts and D1 write access. Select a workers.dev subdomain if the account has none.
2. Run `node scripts/sync/move.mjs archive` to download and authenticate every retained revision locally. The archive contains the original ciphertext.
3. Run `node scripts/sync/move.mjs prepare`. The command checks for the old database in the destination, creates an independent database and Worker with a fresh service token, verifies the secure notification channel, copies the retained history, and compares each encrypted record and its timestamps and ancestry. Repeat after an interruption to resume.
4. Run `node scripts/sync/move.mjs activate`. It rechecks both services and local snapshots before replacing the active configuration. If a newer edit arrived, wait for it to sync, then repeat prepare and activate. The running desktop service picks up the change between sync passes.
5. Open **Settings → Tasks → Tasks & Notes backup → Download recovery key** and store the new file separately. Reopen 1a2o on each paired device while it can reach the host so it obtains the new scoped credentials. An offline device can still use the old service until it reconnects. Confirm live status and inspect edits on all devices before separately retiring the old resources.

The old deployment stays intact. Encrypted transfer state and a copy of the previous host settings remain under `.context/sync/migration/`. Keep that directory private.

## Design references

Notion's engineering write-ups describe durable local records, queued operations and revision-based reconciliation: [offline architecture](https://www.notion.com/blog/how-we-made-notion-available-offline), [record/transaction model](https://www.notion.com/blog/data-model-behind-notion). This implementation keeps every task and note locally instead of applying a cache-eviction policy. It preserves conflicting content rather than claiming a full collaborative text CRDT implementation.

## Validation

- `node --test scripts/sync/core.test.mjs scripts/sync/browser-crypto.test.mjs scripts/sync/worker-api.test.mjs`: encryption/tamper checks, WebCrypto/Node wire compatibility, concurrent local file locking, conflict preservation, scoped device capabilities and revocation, compare-and-swap, idempotency, large snapshots, bounded history and CORS.
- `node --test scripts/sync/workspace-sync.test.mjs scripts/sync/changes.test.mjs scripts/sync/transfer.test.mjs` covers idle checks, lost connections, scoped notifications, device revocation, migration interruption and activation safeguards. Set `MINIFLARE_MODULE` to a Miniflare installation for the Worker tests.
- `node scripts/sync/live-changes-test.mjs` runs an isolated desktop service and browser against two local HTTPS Workers. It requires Miniflare, OpenSSL and Edge. Set `OPENSSL_CLI` to the executable path if needed.
- `node scripts/sync/offline-browser-test.mjs`: cold offline startup at a nested app URL, editing Tasks and Notes, and retaining edits after reload while all host APIs fail.
- `node scripts/sync/direct-cloud-browser-test.mjs`: an isolated fictional workspace on the configured private service; all host APIs return 503, direct encrypted edits reach cloud, a fresh browser retrieves both workspaces, and revoked clients cannot upload while their rejected edit remains local.
- `node scripts/sync/live-test.mjs`: verifies actual local/cloud encrypted snapshots agree, then tests history and fresh-host recovery using a separate synthetic document. Live checks require private host configuration; they never edit real task/note content.

## Autosave ordering

The browser checks the host worker's status before each direct sync. A healthy worker heartbeat within the last 60 seconds gives the host ownership. If that worker is unavailable, a paired browser with connectivity can sync the local copy directly. Both paths use conditional writes against the cloud revision. Save acknowledgements record the detached document actually sent. Editors discard delayed host refreshes after a newer save.

`node scripts/sync/autosave-browser-test.mjs` uses isolated fictional documents and delayed replies to cover in-flight typing, stale Notes/Tasks refreshes, and direct cloud save acknowledgements without connecting to a real cloud account.
