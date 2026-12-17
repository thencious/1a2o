import type {
  ContactSuggestion,
  ContactSuggestionQuery,
} from "@inboxzero/mail-core/queries";
import type { ConfirmedMessage } from "@inboxzero/mail-core/effective-state";
import { jsonStringArray } from "./store-read-utils";
import type { MessageKey } from "@inboxzero/mail-core/identities";
import type { SqlTransaction } from "./driver";

export async function migrateContactSuggestions(tx: SqlTransaction) {
  await tx.exec(`
    CREATE TABLE IF NOT EXISTS contact_interactions (
      account_id TEXT NOT NULL, message_id TEXT NOT NULL, email TEXT NOT NULL,
      name TEXT NOT NULL, sender TEXT NOT NULL, sent INTEGER NOT NULL, last_at INTEGER NOT NULL,
      PRIMARY KEY(account_id, message_id, email)
    );
    CREATE INDEX IF NOT EXISTS contact_interaction_group
      ON contact_interactions(account_id, email, name, sender, sent, last_at DESC);
    CREATE TABLE IF NOT EXISTS contact_stats (
      account_id TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL,
      sender TEXT NOT NULL, sent INTEGER NOT NULL, count INTEGER NOT NULL, last_at INTEGER NOT NULL,
      PRIMARY KEY(account_id, email, name, sender, sent)
    );
    CREATE INDEX IF NOT EXISTS contact_sent_senders ON contact_stats(account_id, sender) WHERE sent = 1;
    CREATE TABLE IF NOT EXISTS contact_tokens (
      account_id TEXT NOT NULL, token TEXT NOT NULL, email TEXT NOT NULL,
      PRIMARY KEY(account_id, token, email)
    );
    CREATE INDEX IF NOT EXISTS contact_tokens_email ON contact_tokens(account_id, email);
    CREATE TABLE IF NOT EXISTS contact_indexed_messages (
      account_id TEXT NOT NULL, message_id TEXT NOT NULL,
      PRIMARY KEY(account_id, message_id)
    );
    CREATE TABLE IF NOT EXISTS contact_backfill_state (
      id INTEGER PRIMARY KEY CHECK(id = 1), after_rowid INTEGER NOT NULL, complete INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO contact_backfill_state VALUES (1, 0, 0);
    INSERT OR IGNORE INTO schema_migrations VALUES (10, '0010-contact-suggestions');
  `);
}

type ContactSource = Pick<
  ConfirmedMessage,
  | "accountId"
  | "messageId"
  | "from"
  | "to"
  | "cc"
  | "receivedAtMs"
  | "roles"
  | "deleted"
>;

function contactsChanged(a: ContactSource, b: ContactSource) {
  return (
    a.deleted !== b.deleted ||
    a.from !== b.from ||
    a.receivedAtMs !== b.receivedAtMs ||
    !sameAddresses(a.to, b.to) ||
    !sameAddresses(a.cc, b.cc) ||
    a.roles.includes("draft") !== b.roles.includes("draft") ||
    a.roles.includes("sent") !== b.roles.includes("sent") ||
    a.roles.includes("spam") !== b.roles.includes("spam")
  );
}
function sameAddresses(a: string[], b: string[]) {
  return (
    a === b ||
    (a.length === b.length && a.every((address, i) => address === b[i]))
  );
}

// A bare key removes evidence for a message that has already gone.
export type ContactUpdate = {
  message: MessageKey | ContactSource;
  previous?: ContactSource | null;
};

export async function indexContactMessages(
  tx: SqlTransaction,
  updates: readonly ContactUpdate[],
) {
  const accounts = new Map<string, Map<string, ContactSource | null>>();
  for (const { message, previous } of updates) {
    const source = "from" in message ? message : null;
    if (previous && source && !contactsChanged(previous, source)) continue;
    let batch = accounts.get(message.accountId);
    if (!batch) {
      batch = new Map();
      accounts.set(message.accountId, batch);
    }
    batch.set(message.messageId, source);
  }
  for (const [accountId, batch] of accounts)
    await indexAccount(tx, accountId, batch);
}

function interactions(message: ContactSource | null) {
  const contacts = new Map<
    string,
    { email: string; name: string; sent: number }
  >();
  const sender = parseAddress(message?.from ?? "");
  if (
    message &&
    !message.deleted &&
    !message.roles.includes("draft") &&
    !message.roles.includes("spam")
  ) {
    if (sender && !isAutomatedAddress(sender.email))
      contacts.set(sender.email, { ...sender, sent: 0 });
    for (const address of [...message.to, ...message.cc]) {
      const contact = parseAddress(address);
      if (!contact || isAutomatedAddress(contact.email)) continue;
      const existing = contacts.get(contact.email);
      contacts.set(contact.email, {
        ...contact,
        name: existing?.name || contact.name,
        sent:
          contact.email !== sender?.email
            ? Number(message.roles.includes("sent"))
            : 0,
      });
    }
  }
  return [...contacts.values()].map((contact) => ({
    ...contact,
    sender: sender?.email ?? "",
    last_at: message?.receivedAtMs ?? 0,
  }));
}

// Batch by account so importing a page doesn't round-trip through WASM for
// every address and prefix. Only names whose evidence was removed need to
// be rebuilt from history, including any other spelling still in use.
async function indexAccount(
  tx: SqlTransaction,
  accountId: string,
  batch: Map<string, ContactSource | null>,
) {
  const keys = [accountId, JSON.stringify([...batch.keys()])];
  const scope =
    "account_id=? AND message_id IN (SELECT value FROM json_each(?))";
  const previous = await tx.query(
    `SELECT email,name,sender,sent,COUNT(*) AS n
    FROM contact_interactions WHERE ${scope} GROUP BY email,name,sender,sent`,
    keys,
  );
  const refresh = new Set(previous.map((row) => String(row.email)));
  if (previous.length) {
    await tx.execute(`DELETE FROM contact_interactions WHERE ${scope}`, keys);
    const group = "account_id=? AND email=? AND name=? AND sender=? AND sent=?";
    for (const row of previous) {
      const params = [accountId, row.email, row.name, row.sender, row.sent];
      await tx.execute(
        `UPDATE contact_stats SET count=count-?,
        last_at=COALESCE((SELECT MAX(last_at) FROM contact_interactions WHERE ${group}),0)
        WHERE ${group}`,
        [row.n, ...params, ...params],
      );
      await tx.execute(
        `DELETE FROM contact_stats WHERE ${group} AND count=0`,
        params,
      );
    }
  }
  const rows = [];
  const names = new Map<string, Set<string>>();
  function addName(email: string, name: string) {
    let variants = names.get(email);
    if (!variants) {
      variants = new Set();
      names.set(email, variants);
    }
    variants.add(name);
  }
  for (const [id, message] of batch) {
    for (const { email, name, sender, sent, last_at } of interactions(
      message,
    )) {
      rows.push([id, email, name, sender, sent, last_at]);
      if (!refresh.has(email)) addName(email, name);
    }
  }
  if (rows.length) {
    await tx.execute(
      `INSERT INTO contact_interactions(account_id,message_id,email,name,sender,sent,last_at)
      SELECT ?,value->>0,value->>1,value->>2,value->>3,value->>4,value->>5 FROM json_each(?)`,
      [accountId, JSON.stringify(rows)],
    );
    await tx.execute(
      `INSERT INTO contact_stats(account_id,email,name,sender,sent,count,last_at)
      SELECT account_id,email,name,sender,sent,COUNT(*),MAX(last_at)
      FROM contact_interactions WHERE ${scope} GROUP BY account_id,email,name,sender,sent
      ON CONFLICT(account_id,email,name,sender,sent) DO UPDATE
      SET count=count+excluded.count,last_at=MAX(last_at,excluded.last_at)`,
      keys,
    );
  }
  if (refresh.size) {
    const emails = [accountId, JSON.stringify([...refresh])];
    const affected =
      "account_id=? AND email IN (SELECT value FROM json_each(?))";
    await tx.execute(`DELETE FROM contact_tokens WHERE ${affected}`, emails);
    const keep = await tx.query(
      `SELECT DISTINCT email,name FROM contact_stats WHERE ${affected}`,
      emails,
    );
    for (const row of keep) addName(String(row.email), String(row.name));
  }
  const tokens = [];
  for (const [email, variants] of names) {
    const prefixes = new Set<string>();
    for (const token of [email, ...variants]) {
      const lower = token.toLowerCase();
      prefixes.add(lower);
      for (const word of lower.split(/[^\p{L}\p{N}]+/u)) prefixes.add(word);
    }
    for (const token of prefixes) if (token) tokens.push([token, email]);
  }
  if (tokens.length)
    await tx.execute(
      `INSERT OR IGNORE INTO contact_tokens(account_id,token,email)
    SELECT ?,value->>0,value->>1 FROM json_each(?)`,
      [accountId, JSON.stringify(tokens)],
    );
  await tx.execute(
    "INSERT OR IGNORE INTO contact_indexed_messages(account_id,message_id) SELECT ?,value FROM json_each(?)",
    keys,
  );
}

export async function indexContactBacklog(tx: SqlTransaction) {
  const [state] = await tx.query(
    "SELECT * FROM contact_backfill_state WHERE id = 1",
  );
  if (state.complete) return { remaining: false };
  const rows = await tx.query(
    `SELECT m.rowid, m.account_id, m.message_id, m.from_address, m.to_json, m.cc_json, m.received_at_ms, m.roles_json, m.deleted FROM messages m
    LEFT JOIN contact_indexed_messages i ON i.account_id = m.account_id AND i.message_id = m.message_id
    WHERE m.rowid > ? AND i.message_id IS NULL ORDER BY m.rowid LIMIT 100`,
    [Number(state.after_rowid)],
  );
  await indexContactMessages(
    tx,
    rows.map((row) => ({
      message: {
        accountId: String(row.account_id),
        messageId: String(row.message_id),
        from: String(row.from_address),
        to: jsonStringArray(row.to_json),
        cc: jsonStringArray(row.cc_json),
        receivedAtMs: Number(row.received_at_ms),
        roles: JSON.parse(String(row.roles_json)),
        deleted: Number(row.deleted) === 1,
      },
    })),
  );
  if (rows.length)
    await tx.execute(
      "UPDATE contact_backfill_state SET after_rowid = ? WHERE id = 1",
      [Number(rows.at(-1)?.rowid)],
    );
  else
    await tx.execute(
      "UPDATE contact_backfill_state SET complete = 1 WHERE id = 1",
    );
  return { remaining: rows.length > 0 };
}

export async function readContactSuggestions(
  tx: SqlTransaction,
  input: ContactSuggestionQuery,
): Promise<ContactSuggestion[]> {
  const query = input.query.trim().toLowerCase();
  if (!query) return [];
  const excluded = [...input.ownAddresses, ...input.excludeEmails].map(
    (email) => email.trim().toLowerCase(),
  );
  const own = input.ownAddresses.map((email) => email.trim().toLowerCase());
  // Match iOS: deliberate sent-to evidence always comes first, then weighted
  // frequency (100 per sent, 1 per received); recency only breaks score ties.
  const rows = await tx.query(
    `
    WITH own AS (
      SELECT value AS email FROM json_each(?)
      UNION SELECT sender FROM contact_stats WHERE account_id = ? AND sent = 1 AND sender != ''
    ), candidates AS (
      SELECT DISTINCT email FROM contact_tokens
      WHERE account_id = ? AND token >= ? AND token < ?
        AND email NOT IN (SELECT value FROM json_each(?))
        AND email NOT IN (SELECT email FROM own)
    ), evidence AS (
      SELECT s.*,
        CASE WHEN s.email != s.sender AND (s.sent = 1 OR s.sender IN (SELECT email FROM own)) THEN s.count ELSE 0 END AS sent_count
      FROM candidates c JOIN contact_stats s ON s.account_id = ? AND s.email = c.email
    ), totals AS (
      SELECT email, SUM(sent_count) > 0 AS sent_to,
        SUM(100 * sent_count + count - sent_count) AS score,
        MAX(last_at) AS last_at FROM evidence GROUP BY email
    ), ranked AS MATERIALIZED (
      SELECT * FROM totals ORDER BY sent_to DESC, score DESC, last_at DESC, email LIMIT 6
    )
    SELECT t.email, (
      SELECT name FROM contact_stats WHERE account_id = ? AND email = t.email AND name != ''
      GROUP BY name ORDER BY SUM(count) DESC, MAX(last_at) DESC, name LIMIT 1
    ) AS name FROM ranked t ORDER BY t.sent_to DESC, t.score DESC, t.last_at DESC, t.email
  `,
    [
      JSON.stringify(own),
      input.accountId,
      input.accountId,
      query,
      `${query}\u{10ffff}`,
      JSON.stringify(excluded),
      input.accountId,
      input.accountId,
    ],
  );
  return rows.map((row) => ({
    emailAddress: String(row.email),
    ...(row.name ? { name: String(row.name) } : {}),
  }));
}

function parseAddress(address: string) {
  const match = address.trim().match(/^(.*?)<([^<>]+)>\s*$/u);
  const email = (match?.[2] ?? address).trim().toLowerCase();
  if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/u.test(email)) return null;
  return {
    email,
    name: (match?.[1] ?? "").trim().replace(/^"|"$/g, "").trim(),
  };
}

function isAutomatedAddress(email: string) {
  const local = email.split("@")[0];
  return (
    /^(?:notifications|mailer-daemon|postmaster|bounce)(?:[+._-]|$)/i.test(
      local,
    ) || /(?:no[._-]?reply|do[._-]?not[._-]?reply)/i.test(local)
  );
}

export async function deleteAccountContactSuggestions(
  tx: SqlTransaction,
  accountId: string,
) {
  for (const table of [
    "contact_interactions",
    "contact_stats",
    "contact_tokens",
    "contact_indexed_messages",
  ]) {
    await tx.execute(`DELETE FROM ${table} WHERE account_id = ?`, [accountId]);
  }
}
