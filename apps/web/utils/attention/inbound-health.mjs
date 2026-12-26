import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const grace = 5 * 60_000;
export function healthPath(root, owner) {
  const key = createHash("sha256").update(owner).digest("hex");
  return resolve(
    /* turbopackIgnore: true */ root,
    ".context",
    `inbound-health-${key}.json`,
  );
}
export function readHealth(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}
export function saveHealth(path, state) {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, JSON.stringify(state), { mode: 0o600 });
  renameSync(temporary, path);
}
export function observeHealth(previous, accounts, now, accountIds = []) {
  const incidents = { ...previous?.incidents };
  const results = accounts ?? [{ id: "monitor", ok: false }];
  if (accounts) {
    const active = new Set(accounts.map((account) => account.id));
    // Only a full check can retire incidents outside the requested subset.
    for (const id of accountIds.length ? accountIds : Object.keys(incidents))
      if (!active.has(id)) delete incidents[id];
  }
  for (const { id, email, ok } of results) {
    if (ok) delete incidents[id];
    else incidents[id] ??= { since: now, email, notified: false };
  }
  return { checkedAt: now, incidents };
}
export function healthWarnings(state, now) {
  const warnings = [];
  for (const [id, incident] of Object.entries(state?.incidents ?? {})) {
    if (now - incident.since < grace) continue;
    warnings.push({
      id,
      since: incident.since,
      message: incident.email
        ? `Incoming mail for ${incident.email} could not be verified. Recent emails may be missing.`
        : "Incoming mail checks are unavailable. Recent emails may be missing.",
    });
  }
  if (
    state &&
    now - state.checkedAt > grace &&
    !warnings.some((w) => w.id === "monitor")
  )
    warnings.push({
      id: "monitor",
      since: state.checkedAt,
      message:
        "Incoming mail checks have stopped. Recent emails may be missing.",
    });
  return warnings;
}
