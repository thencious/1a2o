# Performance and local releases

Run `node scripts/local-openrouter/local.mjs build` at the repository root on an installed Windows workspace. The same path is used by `Build 1a2o.cmd`. The current app stays available while Next compiles and the candidate is checked. Activation moves the tested server from a private port to the app port. The installer keeps control of that process until the handoff and service checks finish.

## Inspect an installed build

```powershell
node scripts/performance/release.mjs
node scripts/performance/release.mjs --probe
Get-Content .context/update-status.json -Raw | ConvertFrom-Json
```

The basic report reads the installed release and counts each JS file once per route. It skips external package junctions. The optional probe starts three short-lived production processes on private loopback ports and checks the login assets and editor entrypoints. Its median measures spawn to a valid response from `/api/health`. The app on port 3000 stays running.

The launcher expects a 200 response with `status: ok` and the `x-workspace-app: 1a2o` header. Older releases without this marker get an additional identity check on `/api/auth/ok`. Current startup probes do not call the sign-in API. To check the database separately, set `HEALTH_API_KEY` and provide the matching `x-health-api-key` header. A supplied key is rejected when the server has no key configured.

The installer records timings in milliseconds. `compile` includes editor assets, Prisma migration checks, Next compilation, TypeScript and the service worker. `package` prepares the runtime and compatible browser assets. `probe` checks the candidate on a private port. `install` covers locking, releasing the old listener, activating the new one and checking required services. `total` ends at ready, before retirement of older releases.

A new server starts privately for each install. A local pipe lets the verified installer ask the previous process to stop accepting requests. The app gets a fresh pipe name and credential for each start. The installer proceeds once the old listener releases the port, while existing requests have up to two minutes to finish. There is a brief interval in which a new request can hit a closed port. The first upgrade from an older launcher, an unresponsive process or a desktop without local IPC uses the original verified process stop. The installer checks the process start time and command before that fallback.

Under `metrics.shell`, `activateMs` measures moving the verified listener onto the app port and checking its response. `commitMs` measures how long it takes the server to acknowledge the installer after the other services are ready. A missing acknowledgement triggers recovery. These durations are included in `install`. An activation time alone cannot tell you how long requests took while the server loaded the first workspace.

## Update timings

On an installed Windows workspace, run the following from the repository root. **This builds and installs a new release.** It runs the same Node command as `Build 1a2o.cmd` and leaves the old server available during compilation. The timing ends before the batch file's manual keypress.

```powershell
node scripts/performance/measure-update.mjs
```

The timer writes timestamped build output to stderr and a JSON report to stdout. `readyMs` runs from launching the updater until it reports the new server ready. `commandMs` includes cleanup and process exit. After exit the timer verifies the active release and requests `/api/health` on port 3000. `healthConfirmedMs` includes that extra request. `milestonesMs` gives the elapsed time at each Next.js milestone, while `stagesMs` contains the installer's own stage durations. These measurements exclude reloading an already open tab, sign-in and account data fetching.

### Observations on one Windows PC

Seconds, measured December 17–18, 2026 with Node 24.22.1. The first row is an earlier installer record. The remaining rows used the outer timer in the order shown, with the app running and existing caches intact. Their median was 85.34 seconds to ready and 86.48 seconds through cleanup.

| Run | Build | Package | Validate | Install | Installer total | Launch to ready | Through cleanup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous UI update | 154.00 | 2.80 | 3.77 | 1.34 | 161.93 | — | — |
| Unchanged rebuild | 88.95 | 2.25 | 3.29 | 1.22 | 95.72 | 95.98 | 97.34 |
| Sidebar and Settings change | 72.51 | 2.30 | 3.05 | 0.85 | 78.72 | 78.94 | 80.20 |
| Repeat with the same app code | 78.66 | 2.15 | 3.05 | 1.17 | 85.05 | 85.34 | 86.48 |

A rebuild with no source changes still goes through the full production build. The first unchanged run took 30.2 seconds to reach the Next.js compiler, which then ran for 36.5 seconds. The changed build reached it in 4.8 seconds and spent 47 seconds compiling, 10.8 seconds checking types and about 10 seconds generating pages and the service worker. The repeat took 23.7 seconds to reach the compiler and 34.3 seconds to compile. Most of the wait preceded installation. Cache state, system load and the edited files can change these timings.

An earlier comparison paired an estimated 379 seconds from release timestamps with one 72.6-second internal installer measurement. Those timings used different start points and workloads. They do not establish a speedup.

A separate startup check on the sidebar build took 15.877, 2.195 and 2.206 seconds to get a healthy response from a new private server process. The median was 2.206 seconds. This probe loads an already built release and excludes compilation, installation and browser rendering.

The changed release measured 96.49 MB and the repeat measured 94.43 MB with `node scripts/performance/release.mjs`. Both counts include assets retained for browsers using the preceding release.

## Historical local comparison

Measured on the same Windows workstation with Node 24.22.1. Sizes are decimal, uncompressed bytes. These are local measurements with warm filesystem caches, and will vary with the machine and workload.

| Local measurement | Before | After |
| --- | ---: | ---: |
| Generated web release, including compatible browser files | 335.5 MB | 94.8 MB |
| Release folders on this machine | 180 | 2 |
| Logical size across those folders | 56.22 GB | 189.1 MB |
| Fresh server process to first healthy response, median of 3 | 10.17 s | 2.34 s |
| Login page JS and CSS, before HTTP compression | 3.22 MB | 2.28 MB |
| Release pointer written to ready | 18.0 s | 1.53 s |

The size comparison counts regular files without following junctions. Hard links contribute once per path. Shared public assets (19.1 MB), dependencies, database files, user data and build caches are separate. The 56.22 GB figure came from accumulated versions on one machine. A fresh installation does not start with that history.

The pointer-to-ready measurement uses the same two timestamps on both versions. That interval includes worker checks while the new server can already respond.

The fresh-process measurement used a loopback request, with no sign-in or provider traffic. Both comparisons used the same readiness endpoint. The earlier runs were 55.58, 10.17 and 9.82 s. The new runs were 2.341, 2.328 and 2.407 s on `/api/auth/ok`. The lighter `/api/health` used by the launcher took a median 2.23 s. A fresh process can still benefit from the OS file cache.

### Browser entry points

The route numbers below measure initial JavaScript in raw kilobytes from the production client manifests, rounded to the nearest kB. Each route includes the shared layout once. The browser can reuse previously downloaded chunks across tabs. The figures exclude lazy chunks and data requests.

| Workspace | Before | After |
| --- | ---: | ---: |
| Mail | 3,111 | 1,887 |
| Messages | 2,781 | 1,407 |
| Contacts | 2,684 | 1,278 |
| Agents | 2,579 | 1,314 |
| Tasks and Notes, per route | 2,493 | 1,228 |
| Calendars | 2,541 | 1,280 |
| Chat | 3,559 | 2,336 |
| Automation | 3,723 | 2,549 |

Shared layouts load workspace navigation and lightweight status. A screen imports its own editor, thread content and action controls as needed. Keep provider SDKs on the server. Importing a screen or SDK in the layout can increase every row in the table.

### Mail and workspace operations

Use the installed web package's TypeScript loader. The following checks use fictional data. The contact lookup creates a temporary encrypted directory and removes it after the test.

```powershell
pnpm.cmd --filter inbox-zero-ai exec node --import tsx ../../scripts/performance/mail-store.mjs
$env:NODE_ENV = "production"
pnpm.cmd --filter inbox-zero-ai exec node --env-file=.env.local --import tsx ../../scripts/performance/workspaces.mjs
```

| Median duration, ms | Before | After |
| --- | ---: | ---: |
| First 200 messages, Node SQLite | 220.72 | 20.98 |
| Changed 200 messages, Node SQLite | 155.86 | 15.17 |
| Replay of the same page, Node SQLite | 151.47 | 2.82 |
| Ten 50-row reads, Node SQLite | 10.50 | 7.88 |
| First 200 messages, SQLite WASM | 581.59 | 46.64 |
| Changed 200 messages, SQLite WASM | 342.42 | 24.02 |
| Replay of the same page, SQLite WASM | 312.67 | 6.90 |
| Ten 50-row reads, SQLite WASM | 31.66 | 31.36 |
| 500 selection lookups in a 500-row mailbox | 18.93 | 0.10 |
| Refresh list of 400 conversations after one draft | 28.89 | 2.17 |
| Look up 200 chats against 2,000 contacts, warm | 5.40 | 0.74 |

The store benchmark uses five measured runs after warm-up, in memory, with SQLite and the browser WASM engine running under Node. The initial insert went from 6,606 driver calls to 40. Replaying identical data went from 1,806 to 12. The WASM view sample varied around the baseline. Most of the gain came from avoiding work on repeated changes. These measurements isolate local work. They exclude network time, disk latency and browser rendering.

The two-account regression in `packages/mail-core/src/engine.test.ts` simulates ten minutes with twenty slow folders and a second inbox. On this workstation the run took 10.06 s before the change and 2.41 s afterward. The engine now skips folders with no pending work, yields during long scans and keeps the host responsive between actual page writes. This measures scheduler overhead using a simulated provider clock.

The workspace benchmark checks that the 399 conversations without a changed draft keep their identity and that an unchanged encrypted contact index is read once. In six separate browser runs with sample data, median time to mount the Tasks editor fell from 255 to 182 ms and Notes from 198 to 162 ms. Run `node scripts/editor/offline-browser-test.mjs` with the release directory as its argument to check both editors offline.

### Returning to Agents

After a web build, run `node scripts/local-agents/retention-browser-test.mjs` from the repository root. It uses Edge by default and accepts another Playwright browser channel as its first argument. The browser loads the Agents workspace with simulated sessions and checks that returning from Notes preserves the transcript, image, draft, selection and scroll position. It also checks that a reader following live output sees new messages immediately and that closing a hidden workspace releases both connections.

## Release layout and recovery

- `apps/web/.next-candidate/cache` holds reusable Turbopack and TypeScript state. Keep it between builds. The separate default `.next` tree belongs to normal Next commands.
- `apps/web/.next-releases` holds generated production releases. Debug maps, deployment traces and compiler state stay out of the packaged app. The packager shares identical server module tables within one folder after a byte comparison. It shortens repeated dependency lists in generated client references without changing their contents or sharing mutable arrays. Unrecognized formats pass through.
- `client-assets.json` lists a build's own browser files. One prior generation stays available for already-open tabs. The installer uses hard links where supported. A tab left open across multiple upgrades may require a reload.
- `.context/active-web-build.json` identifies the live release. `.context/previous-web-build.json` identifies its rollback target. Retirement covers only older, recognized generated releases. Uninstalled newer candidates are preserved. No build step needs to delete personal mail, tasks, notes, credentials or sync history.
- At launch a service log of 8 MiB or more rolls over. Each stream keeps two older logs. A Windows process that holds the file open can defer rotation until the next start.
- Worker ownership is checked against the process start time and command. The updater restarts changed jobs and keeps unaffected jobs running. The Agents terminal bridge is separate from the web server.

If the candidate fails the probe the existing release stays active. If activation fails the installer restores the preceding web pointer and service worker. To reinstall a retained package after a successful upgrade, run the following at the repository root.

```powershell
$previous = (Get-Content .context/previous-web-build.json -Raw | ConvertFrom-Json).directory
node scripts/local-openrouter/release-build.mjs --install-candidate $previous
```

This restores the compiled web release and service worker. Database migrations, dependencies, shared public files and worker source have their own lifecycles. See [Architecture](ARCHITECTURE.md) for the owners of each area and [Sync](SYNC.md) for data recovery.
