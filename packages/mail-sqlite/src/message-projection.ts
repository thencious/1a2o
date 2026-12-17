import {
  applyMetadataChange,
  applyMetadataPatch,
  deriveEffectiveMessage,
  type ConfirmedMessage,
  type PendingEffect,
} from "@inboxzero/mail-core/effective-state";
import type { MessageKey } from "@inboxzero/mail-core/identities";
import type { MessageMetadata } from "@inboxzero/mail-core/messages";
import { PENDING_EFFECT_STATUSES } from "@inboxzero/mail-core/operations";
import type { ProviderChange } from "@inboxzero/mail-core/sync";
import {
  indexContactMessages,
  type ContactUpdate,
} from "./contact-suggestions";
import type { SqlRow, SqlTransaction, SqlValue } from "./driver";
import { indexMessageMetadata } from "./message-search-index";
import { metadataFromRow } from "./store-read-utils";

type LocalChange =
  | {
      kind: "confirmed_change";
      key: MessageKey;
      change: PendingEffect["change"];
    }
  | { kind: "left_folder"; key: MessageKey; folderId: string };
type Change = Extract<ProviderChange, { key: MessageKey }> | LocalChange;
const BATCH_SIZE = 128;

// A transaction publishes one mailbox revision. Fold changes in provider
// order per message, then materialize the final state once. A bare key asks
// for a new projection after a pending operation changed.
export async function refreshMessages(
  tx: SqlTransaction,
  items: readonly (ProviderChange | LocalChange | MessageKey)[],
) {
  const accounts = new Map<string, Map<string, Change[]>>();
  for (const item of items) {
    if ("kind" in item && !("key" in item)) continue;
    const key = "key" in item ? item.key : item;
    let messages = accounts.get(key.accountId);
    if (!messages) {
      messages = new Map();
      accounts.set(key.accountId, messages);
    }
    let changes = messages.get(key.messageId);
    if (!changes) {
      changes = [];
      messages.set(key.messageId, changes);
    }
    if ("kind" in item) changes.push(item);
  }
  for (const [accountId, entries] of accounts) {
    const ids = [...entries.keys()];
    for (let offset = 0; offset < ids.length; offset += BATCH_SIZE) {
      const batch = ids.slice(offset, offset + BATCH_SIZE);
      const placeholders = batch.map(() => "?").join(",");
      const rows = await tx.query(
        `SELECT message_id, ${encodedRow} AS data FROM messages WHERE account_id=? AND message_id IN (${placeholders})`,
        [accountId, ...batch],
      );
      const current = new Map(
        rows.map((row) => [
          String(row.message_id),
          confirmedFromRow(JSON.parse(String(row.data))),
        ]),
      );
      const pending = await pendingForBatch(tx, accountId, batch, placeholders);
      const updates: ConfirmedMessage[] = [];
      const contacts: ContactUpdate[] = [];
      const unchangedByQueue: string[] = [];
      const optimistic: ConfirmedMessage[] = [];
      const removed: string[] = [];
      for (const messageId of batch) {
        const previous = current.get(messageId) ?? null;
        const changes = entries.get(messageId) ?? [];
        const next = changes.reduce<ConfirmedMessage | null>(
          applyChange,
          previous,
        );
        if (next && next !== previous) updates.push(next);
        if (!next || next.deleted) {
          removed.push(messageId);
          if (
            !next &&
            changes.some((change) => change.kind === "message_deleted")
          )
            contacts.push({ message: { accountId, messageId } });
          continue;
        }
        if (pending.has(messageId)) optimistic.push(next);
        else unchangedByQueue.push(messageId);
      }
      await updateConfirmed(tx, accountId, current, updates, contacts);
      if (removed.length)
        await tx.execute(
          "DELETE FROM effective_messages WHERE account_id=? AND message_id IN (SELECT value FROM json_each(?))",
          [accountId, JSON.stringify(removed)],
        );
      for (const message of optimistic) {
        const effective = deriveEffectiveMessage(
          message,
          pending.get(message.messageId) ?? [],
        );
        await tx.execute(writeEffective, [
          ...metadataBindings(effective),
          JSON.stringify(effective.pendingOperationIds),
        ]);
      }
      // Keep the common case in SQLite. Only pending local changes need
      // a second round of decoding, deriving and binding the entire row.
      if (unchangedByQueue.length)
        await tx.execute(copyConfirmed, [
          accountId,
          JSON.stringify(unchangedByQueue),
        ]);
    }
  }
}

const statuses = ["preparing", ...PENDING_EFFECT_STATUSES];

// Return one copy of each command payload, even if a bulk operation touches
// every message in the batch. rowid is also the queue's dependency order.
async function pendingForBatch(
  tx: SqlTransaction,
  accountId: string,
  ids: string[],
  placeholders: string,
) {
  const rows = await tx.query(
    `SELECT o.command_id, COALESCE(o.executable_payload_json,o.payload_json) AS payload,
      json_group_array(t.message_id) AS ids
    FROM operation_targets t JOIN operations o ON o.account_id=t.account_id AND o.command_id=t.command_id
    WHERE t.account_id=? AND t.message_id IN (${placeholders})
      AND (t.outcome IS NULL OR t.outcome NOT IN ('applied','rejected'))
      AND (o.executable_hash IS NOT NULL OR o.status='preparing')
      AND o.status IN (${statuses.map(() => "?").join(",")})
    GROUP BY o.rowid ORDER BY o.rowid`,
    [accountId, ...ids, ...statuses],
  );
  const pending = new Map<string, PendingEffect[]>();
  for (const row of rows) {
    const { change, targets } = JSON.parse(String(row.payload)) as Pick<
      PendingEffect,
      "change"
    > & { targets?: MessageKey[] };
    const selected =
      targets &&
      new Set(
        targets
          .filter((t) => t.accountId === accountId)
          .map((t) => t.messageId),
      );
    for (const messageId of JSON.parse(String(row.ids)) as string[]) {
      // A preparing command names conversations. Its join identifies the targets.
      if (selected && !selected.has(messageId)) continue;
      const effects = pending.get(messageId) ?? [];
      effects.push({
        operationId: String(row.command_id),
        change,
        targets: [{ accountId, messageId }],
      });
      pending.set(messageId, effects);
    }
  }
  return pending;
}

const empty: MessageMetadata = {
  subject: "",
  preview: "",
  from: "",
  to: [],
  cc: [],
  receivedAtMs: 0,
  read: true,
  starred: false,
  folderId: null,
  labelIds: [],
  categoryIds: [],
  roles: [],
  hasAttachments: false,
};

function applyChange(
  current: ConfirmedMessage | null,
  change: Change,
): ConfirmedMessage | null {
  switch (change.kind) {
    case "message_patch":
      if (
        current &&
        !current.deleted &&
        current.version === change.reference.version &&
        current.conversationId === change.reference.conversationId &&
        Object.entries(change.fields).every(
          ([field, value]) => current[field as keyof MessageMetadata] === value,
        )
      )
        return current;
      return {
        ...applyMetadataPatch(current ?? empty, change.fields),
        accountId: change.key.accountId,
        messageId: change.key.messageId,
        conversationId: change.reference.conversationId,
        version: change.reference.version,
        deleted: false,
      };
    case "confirmed_change":
      return current
        ? { ...current, ...applyMetadataChange(current, change.change) }
        : null;
    case "left_folder":
      if (!current || current.deleted || current.folderId !== change.folderId)
        return current;
      return {
        ...current,
        folderId: null,
        labelIds: current.labelIds.filter(
          (id) =>
            id !== change.folderId &&
            !(change.folderId === "inbox" && id.toUpperCase() === "INBOX"),
        ),
        roles: current.roles.filter((role) => role !== "inbox"),
      };
    case "message_deleted":
      return current ? { ...current, deleted: true } : null;
    case "removed_from_scope": {
      if (!current) return null;
      const sameFolder =
        current.folderId != null &&
        (current.folderId === folderIdForBootstrapScope(change.scopeId) ||
          current.folderId === change.scopeId);
      const inbox =
        change.scopeId === "inbox" || change.scopeId.endsWith(":inbox");
      if (!inbox && !(sameFolder && current.roles.includes("inbox")))
        return current;
      return {
        ...current,
        ...applyMetadataChange(current, { kind: "archive" }),
        folderId: sameFolder ? null : current.folderId,
      };
    }
  }
}

export function folderIdForBootstrapScope(scopeId: string) {
  return scopeId.startsWith("folder:")
    ? scopeId.slice("folder:".length)
    : scopeId;
}

// RETURNING reports only rows that were inserted or actually changed.
async function updateConfirmed(
  tx: SqlTransaction,
  accountId: string,
  current: Map<string, ConfirmedMessage>,
  updates: ConfirmedMessage[],
  contacts: ContactUpdate[],
) {
  const metadata: string[] = [];
  if (updates.length) {
    const payload = updates.map((message) => [
      ...metadataBindings(message),
      message.version,
      Number(message.deleted),
    ]);
    const rows = await tx.query(writeConfirmed, [
      accountId,
      JSON.stringify(payload),
    ]);
    const changed = new Set(rows.map((row) => String(row.message_id)));
    for (const message of updates) {
      if (!changed.has(message.messageId)) continue;
      const previous = current.get(message.messageId);
      contacts.push({ message, previous });
      if (
        !message.deleted &&
        (previous?.deleted ||
          previous?.subject !== message.subject ||
          previous.preview !== message.preview ||
          previous.from !== message.from)
      )
        metadata.push(message.messageId);
    }
  }
  await indexContactMessages(tx, contacts);
  await indexMessageMetadata(tx, accountId, metadata);
}

// One column definition for provider and optimistic rows. Keep SQL structure
// static and bind all provider data, including JSON and account identifiers.
const columns = {
  conversation_id: (m) => m.conversationId,
  subject: (m) => m.subject,
  preview: (m) => m.preview,
  external_url: (m) => m.externalUrl ?? null,
  from_address: (m) => m.from,
  to_json: (m) => JSON.stringify(m.to),
  cc_json: (m) => JSON.stringify(m.cc),
  bcc_json: (m) => JSON.stringify(m.bcc ?? []),
  received_at_ms: (m) => m.receivedAtMs,
  read: (m) => Number(m.read),
  starred: (m) => Number(m.starred),
  folder_id: (m) => m.folderId,
  inbox_section: (m) => m.inboxSection ?? null,
  label_ids_json: (m) => JSON.stringify(m.labelIds),
  category_ids_json: (m) => JSON.stringify(m.categoryIds),
  roles_json: (m) => JSON.stringify(m.roles),
  in_inbox: (m) => Number(m.roles.includes("inbox")),
  in_sent: (m) => Number(m.roles.includes("sent")),
  in_draft: (m) => Number(m.roles.includes("draft")),
  in_trash: (m) => Number(m.roles.includes("trash")),
  in_spam: (m) => Number(m.roles.includes("spam")),
  has_attachments: (m) => Number(m.hasAttachments),
  snoozed_until_ms: (m) => m.snoozedUntilMs ?? null,
} satisfies Record<string, (message: ConfirmedMessage) => SqlValue>;
// Return wide snapshots as one value. Each separate column access would
// otherwise cross the SQLite/WASM boundary on every row of a sync page.
const encodedRow = `json_object(${["account_id", "message_id", ...Object.keys(columns), "version", "deleted"].map((name) => `'${name}',${name}`).join(",")})`;
const encode = Object.values(columns);
function metadataBindings(message: ConfirmedMessage) {
  return [
    message.accountId,
    message.messageId,
    ...encode.map((fn) => fn(message)),
  ];
}
const writeEffective = upsert("effective");
const copyConfirmed = upsert("copy");
const writeConfirmed = upsert("confirmed");

function upsert(mode: "confirmed" | "effective" | "copy") {
  const confirmed = mode === "confirmed";
  const table = confirmed ? "messages" : "effective_messages";
  const fields = [
    ...Object.keys(columns),
    ...(confirmed ? ["version", "deleted"] : ["pending_operation_ids_json"]),
  ];
  const row = ["account_id", "message_id", ...fields];
  // WHERE true disambiguates the SELECT join syntax from ON CONFLICT.
  const source =
    mode === "copy"
      ? `SELECT account_id,message_id,${Object.keys(columns).join(",")},'[]'
       FROM messages WHERE account_id=? AND message_id IN (SELECT value FROM json_each(?)) AND deleted=0`
      : confirmed
        ? `SELECT ${row.map((_, i) => `value->>${i}`).join(",")},
       COALESCE((SELECT provider FROM accounts WHERE account_id=?),'google')
       FROM json_each(?) WHERE true`
        : `VALUES (${row.map(() => "?").join(",")})`;
  // SQLite IS NOT is null-safe. Skip no-op updates so replay does not run
  // conversation, membership and search triggers again.
  return `INSERT INTO ${table}(account_id,message_id,${fields.join(",")}${confirmed ? ",provider" : ""})
    ${source}
    ON CONFLICT(account_id,message_id) DO UPDATE SET
      ${fields.map((field) => `${field}=excluded.${field}`).join(",")}
    WHERE (${fields.join(",")}) IS NOT (${fields.map((field) => `excluded.${field}`).join(",")})
    ${confirmed ? "RETURNING message_id" : ""}`;
}

export function confirmedFromRow(row: SqlRow): ConfirmedMessage {
  return {
    ...metadataFromRow(row),
    accountId: String(row.account_id),
    messageId: String(row.message_id),
    conversationId: String(row.conversation_id),
    version: row.version === null ? null : String(row.version),
    deleted: Number(row.deleted) === 1,
  };
}
