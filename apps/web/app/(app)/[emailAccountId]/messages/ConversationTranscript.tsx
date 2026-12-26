"use client";
import { memo, useMemo, type RefObject } from "react";
import {
  Check,
  CheckCheck,
  Clock3,
  CircleAlert,
  Paperclip,
} from "lucide-react";
import type { useMessageHistory } from "@/hooks/useMessageHistory";
import {
  messageDelivery,
  providerKey,
  type mergeMessageOutbox,
} from "@/utils/beeper/message-delivery";
import { canForwardMessage } from "@/utils/beeper/message-forward";
import { messagePreviewLinks } from "@/utils/beeper/message-links";
import type { ChatMessage, Conversation } from "@/utils/beeper/types";
import { messageDisplayTime } from "@/utils/messages/display-time";
import { conversationTheme } from "./conversation-theme";
import { MessageActions } from "./MessageActions";
import { MessageEditor } from "./MessageEditor";
import { MessageText, MessageLinkCards } from "./MessageLinks";
import { MessageMedia } from "./MessageMedia";

export const ConversationTranscript = memo(function ConversationTranscript({
  messages,
  members,
  network,
  allowedReactions,
  scroll,
  editing,
  onEdit,
  onSaved,
  onForward,
  onReply,
  onRecalled,
  updateMessage,
}: {
  messages: ReturnType<typeof mergeMessageOutbox>;
  members?: Conversation[];
  network: string;
  allowedReactions?: string[];
  scroll: RefObject<HTMLDivElement | null>;
  editing?: ChatMessage;
  onEdit: (message?: ChatMessage) => void;
  onSaved: (message: ChatMessage) => void;
  onForward: (message: ChatMessage) => void;
  onReply: (message: ChatMessage) => void;
  onRecalled: (message: ChatMessage) => void;
  updateMessage: ReturnType<typeof useMessageHistory>["updateMessage"];
}) {
  // Two providers can reuse a message ID in the same combined conversation.
  const byId = useMemo(
    () =>
      new Map(
        messages.map((message) => [
          providerKey(message.chatId, message.id),
          message,
        ]),
      ),
    [messages],
  );
  return (
    <>
      {messages.map((message) => {
        const mediaOnly =
          !message.deleted &&
          !message.text.trim() &&
          !message.replyToMessageId &&
          message.attachments.length === 1 &&
          message.attachments.every(
            (item) =>
              item.type === "video" ||
              (item.type === "img" &&
                /image\/(png|jpeg|gif|webp|avif)/.test(item.mime)),
          );
        const inlineDelivery =
          message.outgoing &&
          !message.deleted &&
          !message.attachments.length &&
          !message.attachmentName &&
          !messagePreviewLinks(message.text, message.links).length;
        return (
          <article
            key={message.renderKey}
            data-message-id={message.id}
            data-message-chat-id={message.chatId}
            className={`conversation-theme group/message relative w-fit max-w-[92%] [@media(hover:none)]:[--message-controls:3.5rem] rounded-lg border text-sm ${mediaOnly ? "p-0" : "px-3 py-2"} ${message.outgoing ? "ml-auto bg-muted/60" : "mr-auto bg-background/70"}`}
            style={{
              ...conversationTheme(
                members?.find((member) => member.id === message.chatId)
                  ?.network ?? network,
              ),
              ...(!message.deleted &&
              (message.canReact ||
                message.canRecall ||
                message.canReply ||
                message.canEdit ||
                canForwardMessage(message))
                ? {
                    maxWidth:
                      "min(92%, calc(100% - var(--message-controls, 6rem)))",
                  }
                : {}),
            }}
          >
            <header
              className={`${mediaOnly ? "w-0 min-w-full overflow-hidden px-3 py-2" : "mb-1"} flex items-center gap-3 text-[10px] text-muted-foreground`}
            >
              <span className="min-w-0 flex-1 truncate">
                {message.outgoing ? "You" : message.sender}
              </span>
              <time
                className="shrink-0 whitespace-nowrap"
                title={new Date(message.time).toLocaleString()}
              >
                {messageDisplayTime(message.time, true)}
              </time>
              {message.editedAt && (
                <span
                  title={`Edited ${new Date(message.editedAt).toLocaleString()}`}
                  className="shrink-0"
                >
                  edited
                </span>
              )}
            </header>
            {message.deleted ? (
              <p>Message recalled or deleted</p>
            ) : (
              <>
                {message.replyToMessageId &&
                  (() => {
                    const original = byId.get(
                      providerKey(message.chatId, message.replyToMessageId!),
                    );
                    const quote = original ?? message.replyToPreview;
                    return (
                      <button
                        type="button"
                        aria-label="View replied-to message"
                        className="mb-2 block w-full border-l-2 border-muted-foreground/50 bg-muted/40 px-2 py-1 text-left text-xs text-muted-foreground"
                        onClick={() => {
                          scroll.current
                            ?.querySelector<HTMLElement>(
                              `[data-message-chat-id="${CSS.escape(message.chatId)}"][data-message-id="${CSS.escape(message.replyToMessageId!)}"]`,
                            )
                            ?.scrollIntoView({
                              block: "center",
                              behavior: "smooth",
                            });
                        }}
                      >
                        <span className="block truncate font-medium">
                          {original?.outgoing
                            ? "You"
                            : quote?.sender || "Earlier message"}
                        </span>
                        <span className="block truncate">
                          {original?.deleted
                            ? "Message recalled or deleted"
                            : quote?.text ||
                              (original?.attachments.length
                                ? "Attachment"
                                : "Original message is not loaded")}
                        </span>
                      </button>
                    );
                  })()}
                {editing?.id === message.id &&
                editing.chatId === message.chatId ? (
                  <MessageEditor
                    message={editing}
                    onCancel={() => onEdit(undefined)}
                    onSaved={onSaved}
                  />
                ) : (
                  <>
                    <div className="flex items-end gap-3">
                      <div className="min-w-0">
                        <MessageText text={message.text} />
                      </div>
                      {inlineDelivery && (
                        <MessageDelivery message={message} inline />
                      )}
                    </div>
                    <MessageLinkCards message={message} />
                  </>
                )}
              </>
            )}
            {!message.deleted &&
              message.attachments.map((item) => {
                const url = `/api/user/messages/asset?${new URLSearchParams({ chatId: message.chatId, messageId: message.id, index: String(item.index) })}`;
                return (
                  <div key={item.index} className={mediaOnly ? "" : "mt-2"}>
                    {item.type === "img" &&
                    /image\/(png|jpeg|gif|webp|avif)/.test(item.mime) ? (
                      <MessageMedia
                        key={url}
                        url={url}
                        name={item.name}
                        withHeader={mediaOnly}
                      />
                    ) : item.type === "video" ? (
                      <MessageMedia
                        url={url}
                        name={item.name}
                        video
                        withHeader={mediaOnly}
                      />
                    ) : item.type === "audio" ? (
                      <audio
                        src={url}
                        controls
                        preload="metadata"
                        className="max-w-full"
                      >
                        <track kind="captions" />
                      </audio>
                    ) : null}
                    {!mediaOnly && (
                      <a
                        className="mt-1 block break-all text-xs text-muted-foreground underline"
                        href={url}
                        download={item.name}
                      >
                        {item.name}
                      </a>
                    )}
                  </div>
                );
              })}
            {message.attachmentName && (
              <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                <Paperclip className="size-3" />
                {message.attachmentName}
              </p>
            )}
            <div
              className={
                mediaOnly ? "contents" : "flex items-end justify-between gap-2"
              }
            >
              {!message.deleted &&
                (editing?.id !== message.id ||
                  editing.chatId !== message.chatId) && (
                  <MessageActions
                    media={mediaOnly}
                    message={message}
                    onEdit={() => onEdit(message)}
                    onForward={() => onForward(message)}
                    allowedReactions={allowedReactions}
                    onReply={() => onReply(message)}
                    onRecalled={() => onRecalled(message)}
                    onReaction={(key, remove) => {
                      updateMessage(message.chatId, message.id, (item) => {
                        const reactions = (item.reactions ?? []).map(
                          (reaction) => ({ ...reaction }),
                        );
                        const existing = reactions.find(
                          (reaction) => reaction.key === key,
                        );
                        if (existing) {
                          existing.count += remove ? -1 : existing.mine ? 0 : 1;
                          existing.mine = !remove;
                        } else if (!remove)
                          reactions.push({
                            key,
                            count: 1,
                            mine: true,
                          });
                        return {
                          ...item,
                          reactions: reactions.filter(
                            (reaction) => reaction.count > 0,
                          ),
                        };
                      });
                    }}
                  />
                )}
              {message.outgoing && !message.deleted && !inlineDelivery && (
                <div
                  className={
                    mediaOnly
                      ? "absolute bottom-2 right-2 rounded bg-black/40 px-1"
                      : undefined
                  }
                >
                  <MessageDelivery message={message} />
                </div>
              )}
            </div>
          </article>
        );
      })}
    </>
  );
});

function MessageDelivery({
  message,
  inline = false,
}: {
  message: ReturnType<typeof mergeMessageOutbox>[number];
  inline?: boolean;
}) {
  const state = message.error ? "failed" : messageDelivery(message);
  const Icon =
    state === "read"
      ? CheckCheck
      : state === "sent"
        ? Check
        : state === "pending"
          ? Clock3
          : CircleAlert;
  const label = message.error
    ? "Delivery unconfirmed"
    : state === "read"
      ? "Read"
      : state === "sent"
        ? "Sent"
        : state === "pending"
          ? "Sending"
          : "Delivery failed";
  return (
    <div
      className={
        inline
          ? "ml-auto flex shrink-0 justify-end"
          : "ml-auto mt-1 flex justify-end"
      }
      style={inline ? { paddingBottom: 2 } : undefined}
    >
      <span
        role="img"
        aria-label={label}
        title={message.error || label}
        className={
          state === "failed" ? "text-destructive" : "text-muted-foreground"
        }
      >
        <Icon className="size-3.5" aria-hidden="true" />
      </span>
    </div>
  );
}
