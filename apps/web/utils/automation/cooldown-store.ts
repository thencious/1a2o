import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
} from "@/utils/storage/encrypted-json";
import { withFileLock } from "@/utils/storage/files.mjs";
import {
  type Domain,
  type RuleEvent,
  type Workflow,
  triggerDomain,
} from "./workspace";
import { hashId, workspaceFile } from "./workspace-store";
import type { Observed } from "./events";

type Entry = { at: number; until: number; ticket?: string };
type Ledger = Record<string, Entry>;
type Rule = Pick<Workflow, "id" | "cooldownMs">;
type Scope = Partial<
  Pick<
    RuleEvent,
    | "chatId"
    | "conversationId"
    | "threadId"
    | "mailboxId"
    | "itemId"
    | "calendarKey"
    | "eventId"
    | "calendarId"
    | "connectionId"
  >
>;
export type Cooldowns = Map<Observed, Map<string, number>>;
type Check = { event: Observed; rule: Rule };

// The event id identifies a delivery, not its subject. Keep independent chats,
// mailbox threads, calendar events and other selected items independent.
// Commands without a selection use a single interval for the rule.
function key(rule: Rule, item: Scope) {
  return hashId(
    rule.id,
    item.conversationId ||
      item.chatId ||
      item.threadId ||
      item.eventId ||
      item.itemId,
    item.mailboxId,
    item.calendarKey || item.calendarId,
    item.connectionId,
  );
}

function file(userId: string, domain: Domain) {
  return workspaceFile(userId, `cooldowns-${domain}`);
}
async function read(path: string): Promise<Ledger> {
  return (await readEncryptedJson<Ledger>(path)) ?? {};
}

export async function readCooldowns(userId: string, domain: Domain) {
  const data = await read(file(userId, domain));
  return (rule: Rule, item: Scope, now: number) => {
    if (!rule.cooldownMs) return false;
    const prior = data[key(rule, item)];
    return !!prior && prior.at + rule.cooldownMs > now;
  };
}

// Claim after literal conditions, before matching. A negative AI result also
// counts as a check. The same queued delivery can retry without moving its
// original timestamp. One locked update covers an entire batch.
export async function claimCooldowns(
  userId: string,
  checks: Check[],
  now: number,
): Promise<Cooldowns> {
  const held: Cooldowns = new Map();
  const byDomain = new Map<Domain, Check[]>();
  for (const check of checks) {
    if (!check.rule.cooldownMs) continue;
    const domain = triggerDomain(check.event.trigger);
    const list = byDomain.get(domain) ?? [];
    list.push(check);
    byDomain.set(domain, list);
  }
  for (const [domain, list] of byDomain) {
    const path = file(userId, domain);
    await withFileLock(path, async () => {
      const data = await read(path);
      let dirty = false;
      for (const { event, rule } of list) {
        const scope = key(rule, event.item);
        const ticket = hashId(event.trigger, event.item.id);
        const prior = data[scope];
        if (prior?.ticket === ticket) continue;
        const ms = rule.cooldownMs!;
        if (prior && prior.at + ms > now) {
          const row = held.get(event) ?? new Map<string, number>();
          row.set(rule.id, prior.at + ms);
          held.set(event, row);
          continue;
        }
        data[scope] = { at: now, until: now + ms, ticket };
        dirty = true;
      }
      if (!dirty) return;
      for (const [id, entry] of Object.entries(data))
        if (entry.until <= now) delete data[id];
      await writeEncryptedJson(path, data);
    });
  }
  return held;
}

// Preserve checks made by the old daily classifier on the first upgrade.
// No message text, title or provider identifier is copied to the ledger.
export async function seedMessageCooldowns(
  userId: string,
  rules: Rule[],
  records: Record<string, { at: string; lastAttemptAt?: string }>,
) {
  const path = file(userId, "messages");
  const now = Date.now();
  await withFileLock(path, async () => {
    const data = await read(path);
    let dirty = false;
    for (const [chatId, result] of Object.entries(records)) {
      const at = Date.parse(result.lastAttemptAt ?? result.at);
      if (!Number.isFinite(at) || at > now) continue;
      for (const rule of rules) {
        if (!rule.cooldownMs || at + rule.cooldownMs <= now) continue;
        const id = key(rule, { chatId });
        if (data[id]) continue;
        data[id] = { at, until: at + rule.cooldownMs };
        dirty = true;
      }
    }
    if (dirty) await writeEncryptedJson(path, data);
  });
}
