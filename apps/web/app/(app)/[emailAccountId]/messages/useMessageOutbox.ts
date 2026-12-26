"use client";

import { useMemo } from "react";
import useSWR, { useSWRConfig } from "swr";
import { sendBeeperMessageAction } from "@/utils/actions/beeper";
import { getActionErrorMessage } from "@/utils/error";
import {
  messageDelivery,
  applySendReceipt,
  outboxKey,
  type OutgoingMessage,
} from "@/utils/beeper/message-delivery";
import type { ChatMessage } from "@/utils/beeper/types";
import type { MessageMention } from "@/utils/beeper/mentions";

const emptyOutbox: OutgoingMessage[] = [];
const queues = new Map<string, { settled: Promise<void>; lastTime: number }>();

export function useMessageOutbox(
  chatId: string,
  onSubmitted: () => void,
  members?: { id: string }[],
) {
  const { mutate } = useSWRConfig();
  const key = outboxKey;
  const { data: all = emptyOutbox } = useSWR<OutgoingMessage[]>(key, {
    fetcher: undefined,
    fallbackData: emptyOutbox,
  });
  const update = (change: (entries: OutgoingMessage[]) => OutgoingMessage[]) =>
    mutate<OutgoingMessage[]>(key, (entries) => change(entries ?? []), {
      revalidate: false,
    });
  const outbox = useMemo(() => {
    if (!all.length) return emptyOutbox;
    const visible = new Set([
      chatId,
      ...(members ?? []).map((member) => member.id),
    ]);
    const entries = all.filter(
      (entry) =>
        visible.has(entry.message.chatId) ||
        (entry.receiptChatId && visible.has(entry.receiptChatId)),
    );
    return entries.length ? entries : emptyOutbox;
  }, [all, chatId, members]);
  const pending = outbox.filter(
    (entry) => entry.pendingId && messageDelivery(entry.message) === "pending",
  );
  useSWR(
    pending.length
      ? [
          "beeper-message-receipts",
          chatId,
          JSON.stringify(
            pending.map((entry) => [
              entry.requestId,
              entry.pendingId,
              entry.receiptChatId,
            ]),
          ),
        ]
      : null,
    async () =>
      Promise.all(
        pending.map(async (entry) => {
          try {
            const receiptStartedAt = performance.now();
            const response = await fetch(
              `/api/user/messages/receipt?${new URLSearchParams({ chatId: entry.receiptChatId ?? entry.message.chatId, pendingId: entry.pendingId! })}`,
              { cache: "no-store", signal: AbortSignal.timeout(10_000) },
            );
            if (!response.ok) return null;
            return {
              requestId: entry.requestId,
              receiptStartedAt,
              message: (await response.json()) as ChatMessage,
            };
          } catch {
            return null;
          }
        }),
      ),
    {
      refreshInterval: 2500,
      onSuccess: (receipts) => {
        const resolved = new Map(
          receipts
            .filter((receipt) => receipt !== null)
            .map((receipt) => [receipt.requestId, receipt]),
        );
        if (resolved.size)
          update((entries) =>
            entries.map((entry) => {
              const receipt = resolved.get(entry.requestId);
              return receipt
                ? applySendReceipt(
                    entry,
                    receipt.message,
                    receipt.receiptStartedAt,
                  )
                : entry;
            }),
          );
      },
    },
  );

  const submit = (
    text: string,
    attachments: File[],
    replyTo?: Pick<ChatMessage, "id" | "sender" | "text"> | null,
    mentions?: MessageMention[],
  ) => {
    const previous = queues.get(chatId);
    const now = Math.max(Date.now(), (previous?.lastTime ?? 0) + 1);
    // The connected send APIs accept one file per message.
    const parts = (attachments.length ? attachments : [undefined]).map(
      (file, index) => {
        const requestId = crypto.randomUUID();
        const quote = index === 0 ? replyTo : undefined;
        const message: ChatMessage = {
          id: `local:${requestId}`,
          chatId,
          sender: "You",
          text: index === 0 ? text : "",
          replyToMessageId: quote?.id,
          replyToPreview: quote
            ? { sender: quote.sender, text: quote.text.slice(0, 500) }
            : undefined,
          time: new Date(now + index).toISOString(),
          outgoing: true,
          deleted: false,
          status: "PENDING",
          attachments: [],
        };
        return {
          file,
          entry: { requestId, message, attachmentName: file?.name },
        };
      },
    );
    // Commit the whole batch before encoding the first file.
    update((entries) => [...entries, ...parts.map(({ entry }) => entry)]);
    const task = (previous?.settled ?? Promise.resolve()).then(async () => {
      for (const [index, { file, entry }] of parts.entries()) {
        const { requestId, message } = entry;
        try {
          const attachment = file
            ? {
                name: file.name,
                mime: file.type,
                content: await fileBase64(file),
              }
            : undefined;
          const result = await sendBeeperMessageAction({
            chatId,
            requestId,
            text: message.text,
            replyToMessageId: message.replyToMessageId,
            attachment,
            ...(index === 0 && mentions?.length ? { mentions } : {}),
          });
          if (!result?.data || result.serverError || result.validationErrors)
            throw new Error(getActionErrorMessage(result ?? {}));
          const { pendingMessageID, chatID } = result.data;
          await update((entries) =>
            entries.map((entry) =>
              entry.requestId === requestId
                ? {
                    ...entry,
                    pendingId: pendingMessageID,
                    receiptChatId: chatID,
                  }
                : entry,
            ),
          );
        } catch (error) {
          await update((entries) =>
            entries.map((entry) =>
              entry.requestId === requestId
                ? {
                    ...entry,
                    error:
                      error instanceof Error
                        ? error.message
                        : "Delivery could not be confirmed.",
                  }
                : entry,
            ),
          );
          continue;
        }
        onSubmitted();
      }
    });
    // A failed submission must not block the following messages or retry itself.
    const settled = task.catch(() => {});
    const queue = { settled, lastTime: now + parts.length - 1 };
    queues.set(chatId, queue);
    settled.finally(() => {
      if (queues.get(chatId) === queue) queues.delete(chatId);
    });
  };
  return { outbox, submit };
}

function fileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read this attachment."));
    reader.readAsDataURL(file);
  });
}
