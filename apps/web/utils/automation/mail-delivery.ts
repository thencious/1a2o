import "server-only";
import { unlink } from "node:fs/promises";
import {
  readEncryptedJson,
  writeEncryptedJson,
} from "@/utils/storage/encrypted-json";
import { fileRevision, withFileLock } from "@/utils/storage/files.mjs";
import {
  hashId,
  ownsWorkspace,
  workspaceFile,
  type WorkflowConfig,
} from "./workspace-store";
import type { Invocation } from "./execute";

type Mailbox = { id: string; userId: string };

// One message can have several matching rules and several actions per rule.
// A single provider history row cannot tell us whether delivery finished.
export type PendingDelivery = {
  at: number;
  rules: [id: string, since: number][];
  keys: string[];
};
export type DeliveryAttempt = {
  pending?: PendingDelivery;
  start: (at: Date, book: WorkflowConfig, steps: Invocation[]) => Promise<void>;
};

function pathFor(account: Mailbox, messageId: string) {
  return workspaceFile(
    account.userId,
    `delivery-${hashId(account.id, messageId)}`,
  );
}

export async function hasPendingDelivery(account: Mailbox, messageId: string) {
  return (
    ownsWorkspace(account.userId) &&
    !!(await fileRevision(pathFor(account, messageId)))
  );
}

// The poller and webhook share this lock. Save the selected action identities
// before executing any of them. Actual outcomes live in the shared journal.
// A retry needs no mail content, generated text or provider tokens on disk.
export async function withInboxDelivery<T>(
  account: Mailbox,
  messageId: string,
  resumeOnly: boolean,
  run: (attempt: DeliveryAttempt) => Promise<T[]>,
) {
  const path = pathFor(account, messageId);
  return withFileLock(path, async () => {
    const pending = await readEncryptedJson<PendingDelivery>(path);
    if (resumeOnly && !pending) return []; // Another worker finished first.
    let started = !!pending;
    const result = await run({
      pending,
      async start(at, book, steps) {
        if (started) return;
        const ids = new Set(steps.map((step) => step.ruleId!));
        await writeEncryptedJson(path, {
          at: at.getTime(),
          rules: Array.from(ids, (id) => [id, book.since[id]]),
          keys: steps.map((step) => step.key),
        } satisfies PendingDelivery);
        started = true;
      },
    });
    // Keep on exceptions, including a process interruption. A resolved run
    // can also contain a terminal, unconfirmed write for manual review.
    if (started) await unlink(path);
    return result;
  });
}
