import type { ChatMessage } from "./types";

export type OutgoingMessage = {
  requestId: string;
  message: ChatMessage;
  pendingId?: string;
  receiptChatId?: string;
  providerAliases?: string[];
  receiptStartedAt?: number;
  error?: string;
  attachmentName?: string;
};

export function messageDelivery(message: ChatMessage) {
  if (message.status?.startsWith("FAIL")) return "failed";
  if (message.status === "PENDING") return "pending";
  const seen = message.readReceipts === true ? message.seen : undefined;
  const read =
    typeof seen === "object" && seen !== null
      ? Object.values(seen).some(isReadReceipt)
      : isReadReceipt(seen);
  if (read) return "read";
  return "sent";
}

export function applyReadReceiptPositions<T extends ChatMessage>(
  messages: T[],
): T[] {
  const readThrough = new Map<string, number>();
  for (const message of messages) {
    if (
      !message.readReceipts ||
      message.deleted ||
      message.status === "PENDING" ||
      message.status?.startsWith("FAIL")
    )
      continue;
    // Incoming scalar receipts describe our own read state. Participant maps
    // have already had our own identities removed at the provider boundary.
    const recipientRead = message.outgoing
      ? messageDelivery(message) === "read"
      : typeof message.seen === "object" &&
        message.seen !== null &&
        Object.values(message.seen).some(isReadReceipt);
    const at = Date.parse(message.time);
    if (recipientRead && Number.isFinite(at))
      readThrough.set(
        message.chatId,
        Math.max(
          readThrough.get(message.chatId) ?? Number.NEGATIVE_INFINITY,
          at,
        ),
      );
  }
  return messages.map((message) => {
    const through = readThrough.get(message.chatId);
    if (
      through === undefined ||
      !message.outgoing ||
      message.readReceipts !== true ||
      message.deleted ||
      message.status === "PENDING" ||
      message.status?.startsWith("FAIL") ||
      Date.parse(message.time) > through ||
      !Number.isFinite(Date.parse(message.time))
    )
      return message;
    return { ...message, seen: true };
  });
}

export type HistoryRow = ChatMessage & {
  awaitingSendIds?: string[];
  observedAt?: number;
};
export const outboxKey = "beeper-message-outbox";
export const providerKey = (chatId: string, id: string) =>
  JSON.stringify([chatId, id]);

export function applySendReceipt(
  entry: OutgoingMessage,
  message: ChatMessage,
  receiptStartedAt?: number,
): OutgoingMessage {
  if (messageDelivery(entry.message) !== "pending") return entry;
  const aliases = new Set(entry.providerAliases);
  if (!entry.message.id.startsWith("local:"))
    aliases.add(providerKey(entry.message.chatId, entry.message.id));
  return {
    ...entry,
    receiptStartedAt,
    providerAliases: [...aliases],
    message: {
      ...message,
      replyToMessageId:
        message.replyToMessageId ?? entry.message.replyToMessageId,
      replyToPreview: message.replyToPreview ?? entry.message.replyToPreview,
    },
    error: undefined,
  };
}

// History and send receipts are independent streams. Remember which sends could
// own a newly observed outgoing row until the provider identifies their echoes.
export function stageOutgoingHistory(
  previous: HistoryRow[],
  incoming: HistoryRow[],
  outbox: OutgoingMessage[],
): HistoryRow[] {
  const active = outbox.filter(
    (entry) => !entry.error && messageDelivery(entry.message) === "pending",
  );
  const known = new Map(
    previous.map((row) => [providerKey(row.chatId, row.id), row]),
  );
  const observedAt = performance.now();
  return incoming.map((row) => {
    const prior = known.get(providerKey(row.chatId, row.id));
    if (prior)
      return prior.awaitingSendIds
        ? {
            ...row,
            awaitingSendIds: prior.awaitingSendIds,
            observedAt: prior.observedAt,
          }
        : row;
    if (!row.outgoing || row.transactionId || !active.length) return row;
    const ids = active
      .filter(
        (entry) =>
          entry.message.chatId === row.chatId ||
          entry.receiptChatId === row.chatId,
      )
      .map((entry) => entry.requestId);
    return ids.length ? { ...row, awaitingSendIds: ids, observedAt } : row;
  });
}

export function mergeMessageOutbox(
  messages: HistoryRow[],
  outbox: OutgoingMessage[],
) {
  const remote = new Map(
    messages.map((message) => [
      providerKey(message.chatId, message.id),
      message,
    ]),
  );
  const transactions = new Map(
    messages
      .filter((m) => m.outgoing && m.transactionId)
      .map((m) => [providerKey(m.chatId, m.transactionId!), m]),
  );
  const unresolved = new Map(
    outbox
      .filter(
        (entry) => !entry.error && messageDelivery(entry.message) === "pending",
      )
      .map((entry) => [
        entry.requestId,
        entry.receiptStartedAt ?? Number.NEGATIVE_INFINITY,
      ]),
  );
  const merged = outbox.map((local) => {
    const chatId = local.receiptChatId ?? local.message.chatId;
    const receiptKey = providerKey(local.message.chatId, local.message.id);
    const pendingKey = local.pendingId
      ? providerKey(chatId, local.pendingId)
      : undefined;
    const echoed = transactions.get(providerKey(chatId, local.requestId));
    const actual =
      remote.get(receiptKey) ??
      echoed ??
      (pendingKey ? remote.get(pendingKey) : undefined);
    const current =
      actual &&
      !(
        messageDelivery(actual) === "pending" &&
        messageDelivery(local.message) !== "pending"
      )
        ? actual
        : local.message;
    for (const key of local.providerAliases ?? []) remote.delete(key);
    remote.delete(receiptKey);
    if (pendingKey) remote.delete(pendingKey);
    if (echoed) remote.delete(providerKey(echoed.chatId, echoed.id));
    return {
      ...current,
      replyToMessageId:
        actual?.replyToMessageId ?? local.message.replyToMessageId,
      replyToPreview: actual?.replyToPreview ?? local.message.replyToPreview,
      renderKey: `outgoing:${local.requestId}`,
      error: actual ? undefined : local.error,
      attachmentName: current.attachments.length
        ? undefined
        : local.attachmentName,
    };
  });
  return [...remote.values()]
    .filter(
      (row) =>
        !row.awaitingSendIds?.some(
          (id) =>
            unresolved.has(id) &&
            unresolved.get(id)! <= (row.observedAt ?? Number.POSITIVE_INFINITY),
        ),
    )
    .map((message) => ({
      ...message,
      renderKey: `${message.chatId}:${message.id}`,
      error: undefined as string | undefined,
      attachmentName: undefined as string | undefined,
    }))
    .concat(merged)
    .sort(
      (a, b) =>
        Date.parse(a.time) - Date.parse(b.time) ||
        a.renderKey.localeCompare(b.renderKey),
    );
}

function isReadReceipt(value: boolean | string | undefined) {
  return (
    value === true ||
    (typeof value === "string" && Number.isFinite(Date.parse(value)))
  );
}
