import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { healthPath, readHealth, saveHealth, observeHealth, healthWarnings } from "../../apps/web/utils/attention/inbound-health.mjs";
import { deliverWindowsNotifications } from "./windows-notifications.mjs";

export async function checkInboundHealth({root, owner, secret, python}) {
  if (!owner) return;
  const path = healthPath(root, owner);
  const startedAt = Date.now();
  let accounts;
  try {
    const response = await fetch("http://127.0.0.1:3000/api/cron/inbound-health", {
      headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(65_000),
    });
    if (!response.ok) throw new Error("Mail monitor unavailable");
    accounts = (await response.json()).accounts;
    if (!Array.isArray(accounts)) throw new Error("Invalid mailbox health response");
  } catch { accounts = null; }
  const now = Date.now();
  const state = { ...observeHealth(readHealth(path), accounts, now), startedAt };
  saveHealth(path, state);
  // Windows may enable the system proxy after the mail server has started.
  if (process.platform === "win32" && accounts?.some(a => !a.ok) && healthWarnings(state, now).length) {
    const child = spawn(process.execPath, ["scripts/local-openrouter/local.mjs", "refresh-web-proxy"], {
      cwd: root, detached: true, windowsHide: true, stdio: "ignore",
    });
    child.on("error", error => console.error("Could not check the mail proxy:", error.message));
    child.unref();
  }
  const pending = healthWarnings(state, now).filter(w => !state.incidents[w.id].notified);
  if (!pending.length) return;
  const events = pending.map(w => ({
    id: createHash("sha256").update(w.id + ":" + w.since).digest("hex"),
    title: "Incoming mail needs attention", body: w.message,
    tab: "mail", path: w.id === "monitor" ? "/mail" : `/${w.id}/mail`,
  }));
  const receipts = await deliverWindowsNotifications(events, {root, python});
  for (const [index, warning] of pending.entries())
    if (receipts.ids.includes(events[index].id)) state.incidents[warning.id].notified = true;
  saveHealth(path, state);
}
