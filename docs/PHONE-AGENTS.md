# PC Agents on Android

Use the Chat editor on a phone while Codex runs on your PC. This feature needs 1a2o for Android 1.1.0 or later, a PC running 1a2o with Agents enabled, and a reachable Agents relay. The devices can be on different networks. Both make outbound secure WebSocket connections. There is no USB, VPN, port forwarding, Beeper account or Matrix account to set up.

This pairing only grants access to Agents. Mail and the other tabs use the [regular Android connection](ANDROID.md). You can open Agents even if the main workspace address is offline.

## Connect a phone

1. On the PC, open a conversation in **Agents**. Leave the PC awake and connected.
2. Open **Settings → Agents → Agents on Android**. If you see **Import relay invitation**, ask the relay operator for a private PC invitation file. Open the file here, check the hostname and select **Connect relay**. The operator's first PC is configured during deployment.
3. Select **Pair phone**. Keep the code private. Anyone who pairs can read your open conversations and ask Codex to work with your PC's existing permissions.
4. On Android, open **Agents** or tap **Open Agents** on the connection screen. Tap **Scan QR code**, scan the PC screen and confirm **Pair**. Alternatively, use **Copy link** on the PC and **Paste pairing link** on the phone.
5. Choose a conversation. The QR code is single-use and expires in five minutes. Pairing another phone takes a new code. You can pair up to eight phones with one PC.

## Work from Android

- In 1.1.1 and later, press and hold the title of an open agent to rename the conversation. Tap **Done** or tap outside the field to save. Leaving it empty keeps the original name. The new name also appears on the PC.
- Read a conversation, scroll up for history, select a model and thinking level, and send text. Replies stream into the conversation. While the agent is working, send another message to steer it or clear the input to reveal **Stop**.
- Start or resume conversations, manage the scheduler, use the terminal, attach local files and handle approvals on the PC. A phone sees only existing, open panels with a saved conversation. Closing a panel removes it from the available list.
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

### Privacy and limits

- The invitation authenticates the PC to the phone. Pairing uses an ephemeral public key and JWE with ECDH-ES and AES-256-GCM. Paired devices use authenticated encrypted frames with a fresh handshake and ordered sequence numbers on every connection. The relay can observe IP addresses, channel identifiers, connection times and traffic sizes.
- Android protects pairing credentials and drafts with Android Keystore. The PC stores encrypted device state and operator credentials under `.context/phone-agents`. Back up the operator's private configuration securely. Phone revocation happens on the PC. Installation credentials have no individual expiry or operator revocation panel.
- The PC translates a small set of chat actions. The phone receives conversation text and progress, without a raw terminal, direct file access, local server tokens or an approval API. Prompts can still cause the agent to take actions allowed on the PC. Pair only devices you trust.

### Local checks

With the web dependencies installed, point `MINIFLARE_MODULE` to a local Miniflare installation for the Worker test. Run the browser check after a desktop build.

```powershell
$env:MINIFLARE_MODULE = (Resolve-Path '.context/relay-tools/node_modules/miniflare').Path
node --test scripts/phone-agents/*.test.mjs
node scripts/phone-agents/settings-browser-test.mjs
```

These checks use a local relay and synthetic conversations. Before offering remote access, verify a paired phone over a different network, interrupt a connection during a test turn, and check that revoking the device removes its access.
