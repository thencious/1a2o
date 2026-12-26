import "server-only";
import type { Logger } from "@/utils/logger";
import { linkedRecords } from "./linked-context";
import {
  contextDomain,
  type ContextTab,
  domainNames,
  type Domain,
  type RuleEvent,
} from "./workspace";
import { SafeError } from "@/utils/error";
import { getEmailForLLM } from "@/utils/get-email-from-message";
import { internalDateToDate } from "@/utils/date";
import { extractEmailAddress } from "@/utils/email";
import { previousEmails, emailPreviews } from "./mail-context";
import type { InviteLine } from "@/utils/messages/invite";
import { mailboxProvider, ruleMailbox } from "./mail-target";
import { tabPreviewSize, type PromptScope } from "./prompt-scope";
import { recentChatLines } from "@/utils/messages/conversation-lines";
import { combinedHistory } from "@/utils/messages/combined-history";
import { assertBeeperOwner } from "@/utils/beeper/connection";
import { readAttention } from "@/utils/attention/store";
import { listConversations } from "@/utils/beeper/service";
import { getCalendarMonth } from "@/utils/calendar/month-service";
import { contactDirectory } from "@/utils/contacts/directory";
import { mergeContacts } from "@/utils/contacts/merge";
import { getTodoState } from "@/utils/todo/storage";

export async function tabContext(
  userId: string,
  tabs: ContextTab[],
  logger: Logger,
  primary?: { domain: Domain; limit: number },
) {
  const unique = new Map(tabs.map((tab) => [contextDomain(tab), tab]));
  const context = Object.fromEntries(
    await Promise.all(
      Array.from(unique, async ([domain, link]) => {
        const source = primary?.domain === domain;
        const rows =
          source || typeof link === "string"
            ? await previews(
                userId,
                domain,
                logger,
                source ? primary.limit : tabPreviewSize,
              )
            : await linkedRecords(userId, link, logger);
        return [domainNames[domain], rows] as const;
      }),
    ),
  );
  if (
    tabs.some((tab) => typeof tab !== "string") &&
    JSON.stringify(context).length > maxThreadCharacters
  )
    throw new SafeError(
      "The linked content is too large for one prompt. Reduce the count or narrow the filters.",
    );
  return context;
}

type ThreadWindow = Extract<PromptScope, { scope: "emails" | "lines" }> & {
  before?: number;
};
export type ThreadEntry = InviteLine & { attachments?: string[] };
const maxThreadCharacters = 100_000;

export async function conversationContext(
  userId: string,
  conversationId: string,
  window: ThreadWindow,
) {
  if (window.historyLimit === 0) return [];
  assertBeeperOwner(userId);
  const messages = new Map<string, ThreadEntry>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await combinedHistory(userId, conversationId, cursor);
    for (const m of page.items) {
      if (
        m.deleted ||
        (!m.text?.trim() && !m.attachments?.length) ||
        (window.before !== undefined && !(Date.parse(m.time) <= window.before))
      )
        continue;
      const id =
        m.chatId === conversationId ? m.id : JSON.stringify([m.chatId, m.id]);
      if (!messages.has(id))
        messages.set(id, {
          id,
          senderId: m.senderId ?? "",
          outgoing: m.outgoing,
          sender: m.sender,
          time: m.time,
          text: m.text ?? "",
          attachments: (m.attachments ?? []).map((a) => a.name).slice(0, 4),
        });
    }
    const result = selectThreadEntries([...messages.values()], window);
    // Each member of a merged conversation pages independently. Count a
    // window as complete only after every member has passed its oldest entry.
    const cutoff = Date.parse(result.entries[0]?.time ?? "");
    if (
      !page.hasMore ||
      (result.full &&
        !page.scanned?.some(
          (m) =>
            m.hasMore &&
            (!m.oldestTime || !(Date.parse(m.oldestTime) <= cutoff)),
        ))
    )
      return result.entries;
    if (!page.cursor || seen.has(page.cursor))
      throw new SafeError(
        "The thread history did not advance. Try a smaller window.",
      );
    if (seen.size >= 99) throw largeThread();
    seen.add(page.cursor);
    cursor = page.cursor;
  }
}

async function loadPreviousEmails(
  userId: string,
  item: RuleEvent,
  logger: Logger,
) {
  const account = await ruleMailbox(userId, item.mailboxId);
  const id = item.messageId ?? item.itemId;
  if (!id) throw new SafeError("Choose an email to read its thread.");
  const provider = await mailboxProvider(account, logger);
  const current =
    item.threadId && item.time ? undefined : await provider.getMessage(id);
  const thread = current?.threadId ?? item.threadId;
  if (!thread)
    throw new SafeError(
      "This email has no available thread. Choose Current item.",
    );
  const time = current
    ? internalDateToDate(current.internalDate, {
        fallbackToNow: false,
      }).getTime()
    : item.time;
  const rows = previousEmails(
    await provider.getThreadMessages(thread),
    account.email,
    { messageId: id, threadId: thread, time },
  );
  return { rows, account };
}

export async function mailMatchHistory(
  userId: string,
  item: RuleEvent,
  logger: Logger,
) {
  const { rows } = await loadPreviousEmails(userId, item, logger);
  return emailPreviews(rows);
}

export async function mailThreadContext(
  userId: string,
  item: RuleEvent,
  window: ThreadWindow,
  logger: Logger,
) {
  const { rows, account } = await loadPreviousEmails(userId, item, logger);
  const entries: ThreadEntry[] = [];
  for (const row of rows) {
    const at = internalDateToDate(row.internalDate, {
      fallbackToNow: false,
    }).getTime();
    const mail = getEmailForLLM(row, {
      maxLength: maxThreadCharacters + 1,
      extractReply: true,
      stripSignature: true,
    });
    const sender = mail.from ?? "";
    entries.push({
      id: row.id,
      senderId: extractEmailAddress(sender),
      sender,
      outgoing:
        extractEmailAddress(sender).toLowerCase() ===
        account.email.toLowerCase(),
      time: new Date(at).toISOString(),
      text: mail.content ?? "",
      attachments: mail.attachments
        ?.map((a) => a.filename ?? "")
        .filter(Boolean)
        .slice(0, 4),
    });
  }
  return selectThreadEntries(entries, window).entries;
}

function selectThreadEntries(messages: ThreadEntry[], window: ThreadWindow) {
  messages.sort(
    (a, b) =>
      Date.parse(a.time) - Date.parse(b.time) || a.id.localeCompare(b.id),
  );
  const { historyLimit } = window;
  const result =
    historyLimit === undefined
      ? { entries: messages, full: false }
      : window.scope === "lines"
        ? recentChatLines(messages, historyLimit)
        : {
            entries: messages.slice(-historyLimit),
            full: messages.length >= historyLimit,
          };
  if (
    result.entries.length > 5000 ||
    result.entries.reduce((sum, entry) => sum + entry.text.length, 0) >
      maxThreadCharacters
  )
    throw largeThread();
  return result;
}

function largeThread() {
  return new SafeError(
    "This thread is too large for one prompt. Choose a smaller range.",
  );
}

async function previews(
  userId: string,
  domain: Domain,
  logger: Logger,
  limit: number,
) {
  switch (domain) {
    case "tasks":
    case "notes":
      return (await getTodoState(userId, domain)).tasks
        .filter((t) => !t.completedAt)
        .sort(
          (a, b) =>
            Number(b.updatedAt || b.createdAt) -
            Number(a.updatedAt || a.createdAt),
        )
        .slice(0, limit)
        .map((t) => ({ title: t.title, text: t.notes.slice(0, 500) }));
    case "mail":
      return Object.values((await readAttention(userId)).events)
        .filter((x) => x.tab === "mail")
        .sort((a, b) => b.at - a.at)
        .slice(0, limit)
        .map((x) => ({ from: x.title, subject: x.body }));
    case "messages":
      return (await listConversations(userId)).items
        .slice(0, limit)
        .map((x) => ({ title: x.title, preview: x.preview.slice(0, 500) }));
    case "calendars":
      return (
        await getCalendarMonth(
          userId,
          new Date().toISOString(),
          new Date(Date.now() + 7 * 86_400_000).toISOString(),
          logger,
        )
      ).events
        .slice(0, limit)
        .map((x) => ({ title: x.title, start: x.start, end: x.end }));
    case "agents":
      return Object.values((await readAttention(userId)).agents)
        .slice(0, limit)
        .map((x) => ({ title: x.title, status: x.status }));
    case "contacts":
      return mergeContacts((await contactDirectory(userId)).accounts)
        .slice(0, limit)
        .map((x) => ({ name: x.name, apps: x.profiles.map((p) => p.network) }));
  }
}
