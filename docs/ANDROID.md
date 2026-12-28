# 1a2o for Android

The Android app opens the same 1a2o workspace as your computer in Android System WebView. Mail, Messages, Calendar, Tasks, Notes, Contacts and Tools use the same accounts, data and screens. Home is desktop only. The phone opens Mail by default.

**Only need Agents?** Select **Open Agents** on the connection screen, or choose **Agents** inside the app. Tap **Scan QR code**. If a QR does not appear automatically, choose **Settings → Agents → Pair phone** on the PC. The [phone pairing guide](PHONE-AGENTS.md) covers the personal installer and automatic panel updates. The shared Chat editor, saved conversations and scheduler work over the relay even when the main workspace address is unavailable.

## Connect for the first time

1. [Download the signed Android APK](https://github.com/thencious/1a2o/releases/download/android-v1.2.2/1a2o-android.apk) and open it on the phone. If Android asks, allow installation from the app you used to download it. If you have the previous public preview, choose **Update** to keep local data and pairing. Then open 1a2o.
2. On the computer, open **Settings → General → Android**. Check that the suggested address is reachable from the phone and select **Create pairing code**. The local Windows host enables its private-network listener on port 3012 when requested.
3. On the phone, tap **Scan QR code** and scan the computer screen. Camera permission is only needed for scanning. **Paste pairing link** skips the camera. Use **Enter address and code** if neither is convenient.
4. Check the server address and tap **Connect**. Only enable background notifications here if you want them. You can also turn them on later in the **⋮** menu. Android will ask for notification permission when it is needed.
5. Your existing accounts open together. The computer replaces the code with a confirmation automatically. No individual mailbox or messaging logins are needed just to pair a device.

Keep the computer or server online. Use private HTTP only on a trusted network. Use HTTPS or a private VPN on shared networks or away from home. A pairing code expires after five minutes or its first use. Creating a new code replaces the previous one. The pairing link and QR code grant access to the workspace, so keep them private.

For a development phone connected over USB, `adb reverse tcp:3012 tcp:3012` lets the phone reach the running Windows gateway at `http://127.0.0.1:3012`. After unplugging or restarting, reconnect one authorized USB phone and double-click **[Connect 1a2o USB.cmd](../apps/android/Connect%201a2o%20USB.cmd)** on Windows to restore the mapping. It checks the app and server first, keeps existing port assignments intact and never stores a pairing code. If the phone is showing a connection error, this also retries the page. If you are working in local Tasks and Notes, tap **Reconnect** when ready. Without it, a loopback address refers to the phone itself. To change networks, use **⋮ → Pair again or change server**. Cancelling returns to the current workspace.

## Updating on the phone

Open a workspace tab while the phone can reach your PC. Tap **Update available** above the bottom bar. Closing the notice leaves the current screen in place.

- For workspace changes, tapping the notice reloads the current page. The app checks on return and once a minute while visible.
- On versions through 1.2.2, use **⋮ → Reload** once to load the notice. If your PC offers a newer private Android build, save the APK, open it from Downloads and choose **Update**. Keep the original installed to retain pairing and local data.
- On private builds from 1.2.3, the same button downloads and checks the Android package, then opens Android’s confirmation. If asked, allow installs from 1a2o and return to the app. Android may also ask to verify the file.
- A paired [Agents editor](PHONE-AGENTS.md) can check and apply compatible signed editor changes over its encrypted relay. Full Android packages and the main web workspace use the paired workspace connection.

## Everyday use

- The bottom bar shows Mail, Messages, Calendar, Tasks, Notes and connected Agents. Tap **⋮** for Contacts, Tools and Settings. Tap the pin beside Contacts to keep it in the bottom bar on this device.
- In Mail and Messages, tap the tags icon beside search to show or hide the filters. Hiding them keeps the current filter. Use the folder icon in Mail for Inbox, Sent items, Drafts and Archive.
- In Messages, enter `/draft` for a suggested reply based on the current conversation. Add instructions after the command to guide the draft. Enter `/later` with optional message text to open the scheduler. It starts at one hour and lets you choose a delay, today, tomorrow, or a specific date and time.
- The app remembers your connection and session across restarts. Tasks and Notes keep their own local copies and pin the editor files in private app storage. Clearing app storage or uninstalling removes this device's local copies.
- After one successful connection, choose **Local Tasks and Notes** in the connection menu or **Open local Tasks and Notes** on the retry screen. With [private sync](SYNC.md) configured, the phone can save and receive encrypted edits over the internet while the PC is offline. Without internet, edits stay on the device until it reconnects.
- After moving the backup to another account, reopen the phone app once while it can reach the PC. This refreshes the device grant and the offline editor. Until then the phone can still use the old backup. The phone does not need a Cloudflare login.
- The connection menu contains reload, server details, notification controls, and **Pair again or change server**. A network failure shows a retry screen while retaining the saved connection.
- Android Back closes the keyboard, the current dialog, a selection, or a detail view before leaving the workspace. It exits full-screen media first.
- Hold a tab or tag to open its context menu. Reorderable items have **Move left** and **Move right**. Use the message menu for actions that appear on hover on desktop.
- In Mail, Messages, Contacts and Notes, hold a row to start selection. Tap or hold other rows to toggle them. The combine action appears once you select two conversations or two contacts. Tap **×** or use Android Back to cancel.
- Notes opens on the list. Tap a note or **New note** to open the editor. The dotted grip reorders notes in manual order. Drag by the grip in Tasks to reorder rows. Swipe a formatting toolbar horizontally when space is limited. The phone switches to a full-width editor in short landscape windows.
- Use the section picker at the top of Settings on a phone. **General → Android** lists paired devices and offers **Pair another device** when already connected.
- Files and photos use Android's document picker, including multiple selection. Downloads use the document picker to choose where to save them; generated browser files up to 32 MB are supported. Network downloads stream to the selected destination. Session cookies are never sent to a different download origin after redirects.
- Provider authorization and external websites open in your browser. Google sign-in is not embedded in a WebView. Add and authorize accounts on the computer if your local OAuth callbacks are configured for localhost.
- Background notifications use an optional foreground `remoteMessaging` service, not Firebase or a proprietary push account. It checks the paired server about every 30 seconds, backs off while offline, and consumes events without alerting while 1a2o is foregrounded. Android battery restrictions and server availability affect delivery. Tapping an alert returns to the existing app activity and opens the relevant tab. The ongoing Android notification has a Stop action.

## Build

Requires Node.js 24, pnpm, JDK 17, Gradle 8.11.1, Android platform 35 and build tools 35.0.0. Install the web dependencies from the repository root before opening `apps/android` in Android Studio or running the build script. Gradle bundles the phone Agents editor and its licenses from `apps/web/phone-agents`. The main workspace uses the platform WebView and NanoHTTPD 2.3.1 for its loopback HTTP transport.

```powershell
pnpm --filter inbox-zero-ai... install --frozen-lockfile --ignore-scripts
$env:JAVA_HOME = '<your JDK 17 directory>'
$env:ANDROID_HOME = '<your Android SDK directory>'
powershell -NoProfile -ExecutionPolicy Bypass -File ./apps/android/build.ps1
```

The script also recognizes private toolchains under `.context/android-tools/{jdk,gradle,sdk}`. It runs address validation tests, Android lint, and a debug APK build, then writes `.context/artifacts/1a2o-android.apk` and its SHA-256 hash. These artifacts and build tools are ignored by Git. The Android GitHub Actions workflow produces the same development APK as a downloadable artifact.

A debug APK is suitable for local testing. For a stable signed release, set `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`, then run `powershell -NoProfile -ExecutionPolicy Bypass -File ./apps/android/build.ps1 -Release`. The script can also read local private signing configuration from `.context/android-signing/signing.json`. Keep the same signing key for updates and never commit it.

The relay is covered by JVM HTTP-contract checks (raw multipart bodies, header rewrites, cookie isolation, redirects, and security headers). Chromium verification confirms loopback OPFS, Workers, cryptography, UUIDs and secure-cookie-prefix round trips. After installing the web build, run `node scripts/screenshots/phone-layout-test.mjs` to exercise touch selection, media retry and preview bounds against the built styles. The test uses sample conversations and accepts a Chromium channel as its first argument. Check camera pairing, Android Back, rotation and offline recovery on a physical phone before distributing a release.

For a private update, increase both `versionCode` and `versionName` in `apps/android/app/build.gradle` and run `powershell -NoProfile -ExecutionPolicy Bypass -File ./apps/android/build.ps1 -Personal` on the paired PC. This stages the signed APK and its version and digest in `.context/artifacts`. The app serves that file only to an active paired session belonging to the workspace owner. Keep this artifact private. Only use `-Release` for public distribution. Ordinary web changes require only a PC build.

The Android workflow signs release APKs when the repository has `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` secrets configured. Pull requests build development APKs without release credentials. A signed APK is directly installable; Play Store publication is a separate process.

## Security and privacy

- Pairing codes are not saved after exchange; the session is stored by Android's cookie manager. App backup/device transfer is disabled to avoid silently copying authenticated browser storage.
- The browser loads a loopback-only `http://127.0.0.1` transport so OPFS mail storage, Workers, SubtleCrypto and UUID APIs remain available even when the upstream server uses private-network HTTP. The listener binds only to `127.0.0.1`. Its port is stable per upstream server to preserve local storage; a conflicting saved port produces a retry message rather than silently changing the storage origin.
- Browser cookies are namespaced by upstream server, with only matching cookies restored for relay. Other localhost cookies are never forwarded. The relay never inserts native credentials into an unauthenticated request. Origins, referers and same-server redirects are mapped; upstream TLS certificates are still validated.
- HTTPS is the default. Explicit HTTP is accepted only for private IPv4/IPv6 or loopback addresses; use trusted networks. Redirects during pairing are rejected. Public HTTP servers and credentials embedded in URLs are refused.
- WebView local-file/content access is disabled, mixed content is blocked, and there is no injected native JavaScript object. Certificates are validated normally, including on private networks.
- The source contains no server address, OAuth secret, model API key or personal account. Android stores data locally and connects only to the user-selected server and normal links/integrations used by that server.

Implementation follows the [Android WebView APIs](https://developer.android.com/reference/android/webkit/WebView), [document chooser API](https://developer.android.com/reference/android/webkit/WebChromeClient#onShowFileChooser(android.webkit.WebView,%20android.webkit.ValueCallback%3Candroid.net.Uri[]%3E,%20android.webkit.WebChromeClient.FileChooserParams)), and [remote messaging foreground service type](https://developer.android.com/develop/background-work/services/fgs/service-types#remote-messaging). AGP 8.9 uses [Gradle 8.11.1 and JDK 17](https://developer.android.com/build/releases/agp-8-9-0-release-notes).
