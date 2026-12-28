# PC Agents on Android

Use the same Chat editor, conversation picker and scheduler on Android while Codex runs on the PC. Install Android 1.2.2 or later and keep the PC awake with 1a2o running. The phone and PC can be on different networks. Both connect out to the Agents relay. USB, a VPN and port forwarding are unnecessary.

This pairing only grants access to Agents. Mail and the other tabs use the [regular Android connection](ANDROID.md). You can open Agents even if the main workspace address is offline.

## Connect a phone

1. On the PC, check **Settings → Agents**. If you see **Import relay invitation**, get a private installation file from your relay operator, verify the hostname and select **Connect relay**. Deploying your own relay configures the first PC.
2. On Android, choose **Open Agents** on the connection screen or **Agents** in the app. Tap **Scan QR code** and allow camera access.
3. A connected Android workspace can ask its PC to show the QR automatically. A personal installer can do this even on a new phone. If no code appears, unlock the PC and choose **Settings → Agents → Pair phone**. A standalone public installer needs this manual step until it knows which PC to contact.
4. Scan the code and choose **Pair**. Another option is **Copy link** on the PC and **Paste pairing link** on the phone. Treat either as a password. Each code works once and expires in five minutes.
5. Choose a panel or tap **+**. Each PC supports eight paired phones. Pair a replacement with its own code, then disconnect the old phone when ready.

Older pairings keep their original permissions. To upgrade one, open **Settings → Agents** on the PC, choose **Enable full controls** for that device, then reconnect on Android.

## Work from Android

- **Panels** lists open and saved conversations together, most recent first. Search by title or tap **+** to create an agent. The PC keeps its own panel order.
- Each row shows your latest prompt in quotes and the reply or working status below it. The profile picture has the same status outline as the open panel. Green means connected, amber means working, grey means saved or connecting, and red indicates a lost connection.
- You can read a saved conversation and draft a message without opening a PC panel. Sending your first message or adding a timer reopens the same thread on both devices. If the PC opens that thread first, the phone joins it. The PC must be running and reachable.
- The back arrow returns to the list. Closing a live panel asks for confirmation before closing it on the PC and canceling scheduled calls. The conversation stays in the list.
- Press and hold a title to rename it. Change the model and thinking level, attach files, insert a rule draft, answer requests, or send, steer and stop work in the Chat editor. Replies stream from the PC. Scroll up for earlier turns. The raw CLI stays on the computer.
- **Scheduler** lists calls across agents. Use **+** for a new agent, an existing panel or a saved conversation. The clock on an individual panel opens the same compact scheduler as the desktop. Edit a prompt, adjust timing and model choices, pause, resume or cancel a call. The PC runs scheduled calls while Android is closed.
- Drafts are separate on the two devices. The phone saves its own drafts locally. If a connection drops during a send, check the conversation before retrying. The app never resends the prompt automatically.
- If the PC goes to sleep, wake it and let 1a2o reconnect. You can also use **⋮ → Reconnect**. Check that both devices have the correct time and can reach the relay over HTTPS and secure WebSockets.
- To revoke a phone, choose **Disconnect** beside it in **Settings → Agents** on the PC. This stops further access and leaves running tasks alone. An offline phone may show the PC as unreachable. **⋮ → Forget PC** clears local pairing and unsent agent drafts on the phone. Also disconnect the device on the PC to free its slot.

## Run a shared relay

Only the operator needs to do this. One Cloudflare Worker can serve multiple PCs. Each installation has a separate signed identity, with a separate Durable Object for each active pairing channel. The Worker forwards encrypted data while both ends are online. It has no conversation database or offline delivery queue. Check the [Cloudflare limits and charges](https://developers.cloudflare.com/durable-objects/platform/pricing/) before deployment.

Use the repository root on the operator's PC, with local Agents working and Node.js 24 installed. The following commands create a Worker in the authenticated Cloudflare account and configure this PC. If you already have Wrangler 4, point `WRANGLER_CLI` to its entry file and skip installation.

```powershell
npm install --prefix .context/relay-tools wrangler@4
$env:WRANGLER_CLI = (Resolve-Path '.context/relay-tools/node_modules/wrangler/bin/wrangler.js').Path
node $env:WRANGLER_CLI login
node scripts/phone-agents/setup.mjs deploy
node scripts/local-openrouter/local.mjs ensure
```

For each additional PC, generate a new installation file and deliver it privately to the PC owner. The file is a reusable credential for that installation. Do not publish it or reuse it across PCs. Remove temporary copies after importing.

```powershell
node scripts/phone-agents/setup.mjs issue .context/installation-2.json
```

Import the file in **Settings → Agents** on the other PC. The optional background service starts only on configured installations. The relay creates no new public listener on the PC. Existing Tasks and Notes sync and the local Matrix service are independent.

## Personal Android build

The [standard build](ANDROID.md) packages the shared desktop components. A relay operator can also make a private signed installer for their own PC. Use the same Android signing identity for upgrades. For an existing deployment, update the Worker in the original Cloudflare account first. This preserves pairings.

```powershell
node scripts/phone-agents/setup.mjs update
powershell -NoProfile -ExecutionPolicy Bypass -File ./apps/android/build.ps1 -Personal
node scripts/performance/measure-update.mjs
```

Keep `.context/artifacts/1a2o-android-personal.apk` private. It contains a display-only shortcut and a public verification key. The shortcut asks the PC to display a QR and receives an empty response. It cannot read the invitation or pair the device. The Windows popup needs Python with Tk support. The standard APK omits the shortcut and personal key.

The personal build checks for compatible panel updates through the paired connection. Tap **Update available** above the bottom bar to download only the changed assets. Android verifies the signed manifest and file hashes before switching. If you keep editing while the update installs, reopen Agents to finish. The editor bundled with the APK remains available as a fallback. Changes to native Android code, permissions or the HTML bootstrap need an APK update. The shared interface lives in `apps/web/app/(app)/[emailAccountId]/agents`. The Android entry point, transport and device integrations live in `apps/web/phone-agents`.

### Privacy and limits

- The invitation authenticates the PC to the phone. Pairing uses an ephemeral public key and JWE with ECDH-ES and AES-256-GCM. Paired devices use authenticated encrypted frames with a fresh handshake and ordered sequence numbers on every connection. The relay can observe IP addresses, channel identifiers, connection times and traffic sizes.
- Android protects pairing credentials and drafts with Android Keystore. The PC stores encrypted device state and operator credentials under `.context/phone-agents`. Back up the operator's private configuration securely. Phone revocation happens on the PC. Installation credentials have no individual expiry or operator revocation panel.
- A phone with full controls can read saved conversations, inspect shared artifacts, respond to agent approval requests, manage schedules and ask Codex to work with the PC's permissions. Pair only devices you trust. The relay receives neither local server credentials nor a raw terminal.

### Local checks

With the web dependencies installed, point `MINIFLARE_MODULE` to a local Miniflare installation for the Worker test. Run the browser check after a desktop build.

```powershell
$env:MINIFLARE_MODULE = (Resolve-Path '.context/relay-tools/node_modules/miniflare').Path
node --test scripts/phone-agents/*.test.mjs
node scripts/phone-agents/editor-browser-test.mjs
node scripts/phone-agents/settings-browser-test.mjs
```

These checks use a local relay and synthetic conversations. Before offering remote access, verify a paired phone over a different network, interrupt a connection during a test turn, and check that revoking the device removes its access.
