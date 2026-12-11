import { networkName } from "./network";
import type { BeeperStatus } from "./types";

export function beeperRecoveryNeedsAttention(phase: string) {
  return [
    "connection-required",
    "needs-login",
    "needs-key",
    "confirm-key",
    "retry-required",
    "account-mismatch",
    "verification-disabled",
  ].includes(phase);
}

export function messagingConnectionWarnings(status?: BeeperStatus) {
  if (!status?.configured) return [];
  const warnings = [...(status.connectionWarnings ?? [])];
  for (const account of status.accounts) {
    if (
      ![
        "connection_required",
        "reconnect_required",
        "attention_required",
        "disconnected",
      ].includes(account.status)
    )
      continue;

    const network = networkName(account.network);
    const name =
      account.source === "Direct"
        ? `${network} (direct)`
        : `${network} in Beeper`;
    let message = `${name} needs attention.`;
    if (
      account.status === "reconnect_required" ||
      account.status === "connection_required"
    )
      message = `${name} needs to reconnect.`;
    if (account.status === "disconnected") message = `${name} is disconnected.`;
    warnings.push({
      id: `${account.source ?? "Beeper"}:${account.id}:${account.status}`,
      message,
      target:
        account.source === "Direct"
          ? { source: "direct", networkKey: account.networkKey }
          : { source: "beeper" },
    });
  }
  return warnings;
}
