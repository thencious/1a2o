import "server-only";
import { mailLabelReader } from "@/utils/automation/mail-labels";
import type { Domain, Workflow } from "@/utils/automation/workspace";
import type { Observed } from "@/utils/automation/events";
import type { mailObservations } from "@/utils/automation/mail-event";
import type { EmailProvider } from "@/utils/email/types";
import prisma from "@/utils/prisma";
import type { Logger } from "@/utils/logger";
import { createEmailProvider } from "@/utils/email/provider";
import { beeperInbox, beeperSession } from "@/utils/beeper/connection";
import { allowedConversation } from "@/utils/beeper/conversations";
import { networkName } from "@/utils/beeper/network";
import { messagingDisplayName } from "@/utils/contacts/conversation-names";
import { loadConversationNames } from "@/utils/contacts/load-conversation-names";
import { getTodoState } from "@/utils/todo/storage";
import { taskSignals } from "@/utils/todo/task-signals";
import { readAgentAttention } from "./agents";
import { convert } from "html-to-text";
import {
  enqueueAttention,
  eventId,
  observeAgent,
  attentionCounts,
  suppressViewedMessages,
} from "./policy";
import { readAttention, updateAttention } from "./store";
import type { AttentionEvent, AttentionState } from "./types";

type RuleCollector = {
  sources: ReadonlySet<Domain>;
  events: Observed[];
  persist?: (events: Observed[]) => Promise<void>;
  mail: typeof mailObservations;
  mailRules?: Workflow[];
  sentSince?: (email: string, mailboxId: string) => number | undefined;
};
const running = new Map<string, Promise<Awaited<ReturnType<typeof collect>>>>();
const messageTitleSeparator = " \u00b7 ";
export async function collectAttention(
  userId: string,
  logger: Logger,
  rules?: RuleCollector,
) {
  const pending = running.get(userId);
  if (pending) return pending;
  const job = collect(userId, logger, rules).finally(() =>
    running.delete(userId),
  );
  running.set(userId, job);
  return job;
}
async function collect(userId: string, logger: Logger, rules?: RuleCollector) {
  const state = await readAttention(userId);
  const now = Date.now();
  const accounts = await prisma.emailAccount.findMany({
    where: { userId, account: { refresh_token: { not: null, notIn: [""] } } },
    select: { id: true, email: true, account: { select: { provider: true } } },
  });
  const primary = accounts[0]?.id;
  const errors: string[] = [];
  const guard = async (name: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch {
      errors.push(`${name} notification source is temporarily unavailable.`);
    }
  };
  await Promise.all([
    ...accounts.map((account) =>
      guard("Mail", async () => {
        const source = `mail:${account.id}`;
        const cutoff = state.checkpoints[source] ?? state.startedAt;
        const provider = await createEmailProvider({
          emailAccountId: account.id,
          provider: account.account.provider,
          logger,
        });
        const readLabels = mailLabelReader(
          provider,
          rules?.mailRules,
          account.id,
        );
        let pageToken: string | undefined;
        let retryLabels = false;
        const cursors = new Set<string>();
        do {
          const page = await provider.getMessagesWithPagination({
            after: new Date(Math.max(state.startedAt, cutoff - 60_000)),
            before: new Date(now),
            inboxOnly: true,
            unreadOnly: !rules?.sources.has("mail"),
            includeDrafts: false,
            maxResults: 20,
            format: rules?.sources.has("mail") ? "full" : "metadata",
            pageToken,
          });
          for (const mail of page.messages) {
            const at = Number(mail.internalDate) || Date.parse(mail.date);
            if (!Number.isFinite(at) || at < state.startedAt || at > now)
              continue;
            if (
              mail.labelIds?.some((label) =>
                ["SPAM", "TRASH", "DRAFT"].includes(label),
              )
            )
              continue;
            if (rules?.sources.has("mail")) {
              // A missing label directory must not block unrelated unread alerts
              // or let an exclusion run against a falsely empty list.
              const labels = await readLabels(mail).catch(() => {
                retryLabels = true;
                return null;
              });
              if (labels !== null)
                rules.events.push(
                  ...rules.mail(
                    mail,
                    account,
                    provider.isSentMessage(mail) ? "Outgoing" : "Incoming",
                    at,
                    labels,
                  ),
                );
              if (!mail.labelIds?.includes("UNREAD")) continue;
            }
            const path = `/${account.id}/mail?accountScope=all&thread-account-id=${encodeURIComponent(account.id)}&thread-id=${encodeURIComponent(mail.threadId || mail.id)}`;
            enqueueAttention(state, {
              id: eventId(source, mail.id),
              tab: "mail",
              title: clean(mail.headers.from || account.email, 160),
              body: clean(
                mail.subject || mail.headers.subject || "(no subject)",
                400,
              ),
              at,
              path,
            });
          }
          pageToken = page.nextPageToken;
          if (pageToken && cursors.has(pageToken))
            throw new Error("Mail pagination did not advance");
          if (pageToken) cursors.add(pageToken);
        } while (pageToken);
        if (retryLabels)
          errors.push(
            "Mail labels are temporarily unavailable. Automations will retry.",
          );
        else state.checkpoints[source] = now;
        const since = rules?.sentSince?.(account.email, account.id);
        if (rules && since !== undefined)
          await guard("Sent mail", () =>
            collectSent(
              account,
              provider,
              rules,
              state,
              since,
              now,
              readLabels,
            ),
          );
      }),
    ),
    guard("Messages", () =>
      collectMessages(userId, state, primary, now, rules),
    ),
    guard("Tasks", async () => {
      if (!primary) return;
      const { tasks } = await getTodoState(userId);
      const signals = await taskSignals(userId, tasks, now);
      for (const time of signals) {
        if (time.kind !== "remind") continue;
        const task = tasks.find((t) => t.id === time.taskId);
        const deliveredAt = Math.max(time.at, time.recordedAt ?? 0);
        if (
          !task ||
          time.at > now ||
          Math.max(deliveredAt, Number(task.createdAt) || 0) < state.startedAt
        )
          continue;
        enqueueAttention(state, {
          id: eventId("todo", `${task.id}:${time.at}:${time.due}`),
          tab: "todo",
          title: "Time to start your task",
          body: clean(task.title, 400),
          path: `/${primary}/todo`,
          at: deliveredAt,
        });
      }
    }),
    guard("Agents", async () => {
      if (!primary || process.env.LOCAL_AGENTS_ENABLED !== "true") return;
      for (const agent of await readAgentAttention()) {
        const signal = observeAgent(state, agent, `/${primary}/agents`, now);
        if (signal && rules?.sources.has("agents"))
          rules.events.push({
            trigger: signal.trigger,
            item: {
              id: signal.id,
              title: agent.title,
              text: signal.text,
              time: now,
            },
          });
      }
    }),
  ]);
  if (rules?.events.length) await rules.persist?.(rules.events);
  return updateAttention(userId, (current) => {
    current.startedAt = Math.min(current.startedAt, state.startedAt);
    for (const [source, at] of Object.entries(state.checkpoints))
      current.checkpoints[source] = Math.max(
        current.checkpoints[source] ?? 0,
        at,
      );
    for (const event of Object.values(state.events))
      enqueueAttention(current, event);
    suppressViewedMessages(current, Date.now());
    current.agents = state.agents;
    const events = Object.values(current.events)
      .filter((event) => !event.deliveredAt && !event.readAt)
      .sort((a, b) => a.at - b.at)
      .slice(0, 50)
      .map(normalizePendingMessageTitle);
    // Windows re-reads these events by ID before displaying them.
    for (const event of events) current.events[event.id] = event;
    return {
      enabled: true,
      counts: attentionCounts(current),
      events,
      errors,
    };
  });
}
async function collectMessages(
  userId: string,
  state: AttentionState,
  primary: string | undefined,
  now: number,
  rules?: RuleCollector,
) {
  if (!primary || process.env.LOCAL_BEEPER_ENABLED !== "true") return;
  const { client, settings } = await beeperInbox(userId);
  const cutoff = state.checkpoints.messages ?? state.startedAt;
  // Search indexing can lag behind the live conversation feed. Read unread
  // conversations directly, with overlap for delayed bridge delivery.
  const since = Math.max(state.startedAt, cutoff - 15 * 60_000);
  let chatCursor: string | undefined;
  const chatCursors = new Set<string>();
  let names: ReturnType<typeof loadConversationNames> | undefined;
  do {
    const chats = await client.chats.list({
      limit: 200,
      cursor: chatCursor,
      direction: "before",
    });
    for (const chat of chats.items) {
      if (
        ((!chat.unreadCount || chat.isMuted) &&
          !(
            rules?.sources.has("messages") &&
            Date.parse(chat.lastActivity ?? "") >= since
          )) ||
        chat.merge ||
        !allowedConversation(chat, settings.groups)
      )
        continue;
      const room = await beeperSession(userId, chat.id);
      let title: string | undefined;
      let cursor: string | undefined;
      const cursors = new Set<string>();
      do {
        const page = await room.client.messages.list(chat.id, {
          cursor,
          direction: "before",
        });
        for (const message of page.items) {
          const at = Date.parse(message.timestamp);
          if (
            message.isSender ||
            message.isDeleted ||
            message.isHidden ||
            (!rules?.sources.has("messages") && message.isUnread === false) ||
            !Number.isFinite(at) ||
            at < since ||
            at > now
          )
            continue;
          if (title === undefined) {
            names ??= loadConversationNames(
              userId,
              client.accounts.list().catch(() => []),
            );
            const { displayName } = await names;
            title = displayName(chat);
          }
          const name =
            title ||
            messagingDisplayName(message.senderName ?? "", chat.network) ||
            "New message";
          if (rules?.sources.has("messages")) {
            rules.events.push({
              trigger: "messages.received",
              item: {
                id: eventId(chat.id, message.id),
                chatId: chat.id,
                messageId: message.id,
                title: name,
                text: (message.text ?? "").slice(0, 8000),
                sender: message.senderName || name,
                account: chat.accountID,
                network: networkName(chat.network),
                time: at,
              },
            });
            if (chat.isMuted || !chat.unreadCount || message.isUnread === false)
              continue;
          }
          enqueueAttention(state, {
            id: eventId("messages", message.id),
            tab: "messages",
            title: clean(
              `${name}${messageTitleSeparator}${networkName(chat.network)}`,
              160,
            ),
            body: clean(
              message.text ||
                (message.attachments?.length ? "Attachment" : "New message"),
              400,
            ),
            path: `/${primary}/messages?chatId=${encodeURIComponent(chat.id)}&notification=${encodeURIComponent(message.id)}`,
            at,
          });
        }
        if (
          !page.hasMore ||
          !page.items.some((message) => Date.parse(message.timestamp) >= since)
        )
          break;
        if (!page.oldestCursor || cursors.has(page.oldestCursor))
          throw new Error("Messages pagination did not advance");
        cursor = page.oldestCursor;
        cursors.add(cursor);
      } while (cursor);
    }
    if (!chats.hasMore) break;
    if (!chats.oldestCursor || chatCursors.has(chats.oldestCursor))
      throw new Error("Conversations pagination did not advance");
    chatCursor = chats.oldestCursor;
    chatCursors.add(chatCursor);
  } while (chatCursor);
  state.checkpoints.messages = now;
}

function normalizePendingMessageTitle(event: AttentionEvent) {
  if (event.tab !== "messages") return event;
  const separator = event.title.lastIndexOf(messageTitleSeparator);
  if (separator < 0) return event;
  const name = event.title.slice(0, separator);
  const network = event.title.slice(separator + messageTitleSeparator.length);
  const displayName = messagingDisplayName(name, network);
  return displayName === name
    ? event
    : { ...event, title: `${displayName}${messageTitleSeparator}${network}` };
}

function clean(value: string, limit: number) {
  return convert(value, { wordwrap: false })
    .replace(
      // biome-ignore lint/suspicious/noControlCharactersInRegex: Remove control characters from untrusted notification text.
      /[\u0000-\u001f]/g,
      " ",
    )
    .trim()
    .slice(0, limit);
}

async function collectSent(
  account: { id: string; email: string },
  provider: EmailProvider,
  rules: RuleCollector,
  state: AttentionState,
  since: number,
  now: number,
  readLabels: ReturnType<typeof mailLabelReader>,
) {
  const key = `sent:${account.id}`;
  const from = Math.max(
    state.startedAt,
    since,
    now - 86_400_000,
    (state.checkpoints[key] ?? 0) - 15_000,
  );
  if (from >= now || (state.checkpoints[key] ?? 0) > now - 30_000) return;
  const seen = new Set<string>();
  let pageToken: string | undefined;
  do {
    const page = await provider.getSentMessageIds({
      after: new Date(from),
      before: new Date(now),
      // Outlook's batch method starts one request per ID.
      maxResults: provider.name === "google" ? 20 : 4,
      pageToken,
    });
    const ids = page.messages.map((message) => message.id);
    const batch = ids.length > 1 ? await provider.getMessagesBatch(ids) : [];
    const byId = new Map(batch.map((message) => [message.id, message]));
    for (const id of ids) {
      // A partial batch is not a complete page. Re-fetch just the missing
      // items before moving the cursor past them.
      const sent = byId.get(id) ?? (await provider.getMessage(id));
      const at = Number(sent.internalDate) || Date.parse(sent.date);
      if (
        !Number.isFinite(at) ||
        at < from ||
        at > now ||
        !provider.isSentMessage(sent) ||
        sent.labelIds?.some((x) => ["SPAM", "TRASH", "DRAFT"].includes(x))
      )
        continue;
      rules.events.push(
        ...rules.mail(sent, account, "Outgoing", at, await readLabels(sent)),
      );
    }
    pageToken = page.nextPageToken;
    if (pageToken && seen.has(pageToken))
      throw new Error("Sent pagination did not advance");
    if (pageToken) seen.add(pageToken);
  } while (pageToken);
  state.checkpoints[key] = now;
}
