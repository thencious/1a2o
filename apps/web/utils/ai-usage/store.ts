import "server-only";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { openLedger, type Ledger } from "./ledger.mjs";

let active: { file: string; ledger: Ledger } | undefined;

export function isUsageOwner(userId: string) {
  return (
    !!userId &&
    userId ===
      (process.env.LOCAL_BEEPER_OWNER_ID || process.env.LOCAL_AGENTS_OWNER_ID)
  );
}

export function ownerLedger(userId: string) {
  if (!isUsageOwner(userId))
    throw new Error("Only the local workspace owner can read usage.");
  const folder = resolve(localWorkspaceRoot(), ".context/ai-usage");
  const file = resolve(
    folder,
    `${createHash("sha256").update(userId).digest("hex")}.sqlite`,
  );
  if (active?.file === file) return active.ledger;
  mkdirSync(folder, { recursive: true });
  const ledger = openLedger(file);
  active = { file, ledger };
  return ledger;
}
