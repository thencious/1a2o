"use client";
import { ScrollPreload } from "@inboxzero/mail-ui/ScrollPreload";

import { RuleDraftStrip } from "@/components/RuleDraftStrip";

import { PendingMessageAttachment } from "./PendingMessageAttachment";
import { MessageLaterDialog } from "./MessageLaterDialog";
import { ScheduledMessageRow } from "./ScheduledMessageRow";
import { MessageInvitation } from "./MessageInviteDialog";
import {
  matchingMessageCommands,
  resolveMessageCommand,
} from "@/utils/messages/commands";
import { runMessageCommandAction } from "@/utils/actions/message-command";
import { workflowsUrl } from "@/hooks/useWorkflows";
import { useCommandBindings } from "@/hooks/useCommandBindings";
import { triggerDomain } from "@/utils/automation/workspace";
import { commandChip, CommandCaption } from "@/components/CommandAppearance";
import { matchHotkeyRule, normalizeText } from "@/utils/automation/activation";
import {
  consumeRuleDraftAction,
  runManualRuleAction,
} from "@/utils/actions/workspace-rules";
import { useChatCommands } from "@/providers/ChatProvider";
import { useAccount } from "@/providers/EmailAccountProvider";
import { useSidebar } from "@/components/ui/sidebar";
import { toastError, toastInfo } from "@/components/Toast";
import { FileDropHint, useFileDrop } from "@/components/FileDropHint";
import type { MessageInviteResult } from "@/utils/messages/invite";
import type { ScheduledMessagePreview } from "@/utils/messages/later-time";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import useSWR, { useSWRConfig } from "swr";
import { useStableCallback } from "@/hooks/useStableCallback";
import { ConversationTranscript } from "./ConversationTranscript";
import { conversationGradient, conversationTheme } from "./conversation-theme";
import { networkName } from "@/utils/beeper/network";
import { ArrowLeft, Paperclip, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadingContent } from "@/components/LoadingContent";
import { getActionErrorMessage } from "@/utils/error";
import { WorkspaceAlert } from "@/components/workspace/WorkspaceAlerts";
import { usePrependAnchor } from "@/hooks/usePrependAnchor";
import { useMessageHistory } from "@/hooks/useMessageHistory";
import { persistMessageDraft } from "@/hooks/useMessageDrafts";
import { inlineMessageCommandEvent } from "@/utils/messages/slash-context";
import { leadingCommand, slashAtBoundary } from "@/utils/messages/slash-input";
import { messageDraftPrefix } from "@/utils/beeper/message-drafts";
import type {
  ChatMessage,
  Conversation,
  MessagePage,
} from "@/utils/beeper/types";
import {
  mergeMessageOutbox,
  applyReadReceiptPositions,
  providerKey,
} from "@/utils/beeper/message-delivery";
import { useMessageOutbox } from "./useMessageOutbox";
import { useComposerField } from "./useComposerField";
import {
  MessageMentionPicker,
  useMessageMentions,
} from "./MessageMentionPicker";
import { useFocusedConversation } from "@/hooks/useFocusedConversation";
import { conversationHistoryScope } from "@/utils/messages/conversation-groups";
import { readMessages } from "@/hooks/useMessagingStatus";
import type { RoomPresence } from "@/utils/messages/presence";
import { ConversationPresence } from "./ConversationPresence";
import { formatScheduledMessageTime } from "@/utils/messages/display-time";

export function ConversationThread({
  conversation,
  statuses,
  compactHeader,
  onBack,
  onSent,
  onForward,
}: {
  conversation: Conversation;
  statuses?: RoomPresence;
  compactHeader?: ReactNode;
  onBack: () => void;
  onSent: () => void;
  onForward: (message: ChatMessage) => void;
}) {
  const compact = !!compactHeader;
  const scope = conversationHistoryScope(conversation);
  const [sendingVia, setSendingVia] = useComposerField(
    scope,
    "via",
    conversation.id,
  );
  const destination =
    conversation.members?.find((member) => member.id === sendingVia) ??
    conversation;
  const {
    history,
    refresh,
    refreshError,
    loadOlder,
    olderError,
    loadingOlder,
    updateMessage,
  } = useMessageHistory(
    `/api/user/messages/thread?chatId=${encodeURIComponent(conversation.id)}${conversation.members ? "&combined=1" : ""}`,
    scope,
    readMessages<MessagePage>,
  );
  const draftKey = messageDraftPrefix + conversation.id;
  const [text, setText] = useComposerField(conversation.id, "text", () => {
    try {
      return localStorage.getItem(draftKey) || "";
    } catch {
      return "";
    }
  });
  const literalKey = `1a2o-literal-slash:${conversation.id}`;
  const [literalTrigger, setLiteralTrigger] = useComposerField(
    conversation.id,
    "literal",
    () => {
      try {
        return !!localStorage.getItem(literalKey);
      } catch {
        return false;
      }
    },
  );
  const markLiteral = (literal: boolean) => {
    setLiteralTrigger(literal);
    try {
      if (literal) localStorage.setItem(literalKey, "1");
      else localStorage.removeItem(literalKey);
    } catch {}
  };
  const { mutate: mutateCache } = useSWRConfig();
  const commandsBook = useCommandBindings("messages");
  const commandText = literalTrigger ? "" : leadingCommand(text) || text;
  const [preferredHeight, setPreferredHeight] = useState(() => {
    try {
      return Math.max(
        40,
        Math.min(
          360,
          Number(localStorage.getItem("inbox-zero-message-composer-height")) ||
            40,
        ),
      );
    } catch {
      return 40;
    }
  });
  const [draftHeight, setDraftHeight] = useState(0);
  const composerHeight = Math.max(preferredHeight, draftHeight);
  const composerDrag = useRef<{ y: number; height: number } | null>(null);
  const resizeComposer = (height: number) => {
    const next = Math.round(
      Math.max(
        40,
        Math.min(Math.min(360, Math.max(40, window.innerHeight * 0.5)), height),
      ),
    );
    setDraftHeight(0);
    setPreferredHeight(next);
    try {
      localStorage.setItem("inbox-zero-message-composer-height", String(next));
    } catch {}
  };
  const [later, setLater] = useState<{
    chatId: string;
    message: string;
    keepDraft: boolean;
    ruleRunId: string;
    scheduleId: string;
    command: string;
    minutes: number;
  } | null>(null);
  const laterRecipient = [
    conversation.title,
    networkName(destination.network),
    destination.account,
  ]
    .filter(Boolean)
    .join(" · ");
  const [attachments, setAttachments] = useComposerField<
    { id: string; file: File }[]
  >(scope, "attachments", []);
  const attachFiles = (files: File[]) => {
    if (destination.readOnly) return "This conversation is read-only";
    const accepted = files
      .filter((file) => file.size <= 17_000_000)
      .map((file) => ({ id: crypto.randomUUID(), file }));
    if (accepted.length) setAttachments((current) => [...current, ...accepted]);
    const problem =
      accepted.length !== files.length
        ? "Files over 17 MB weren’t attached"
        : undefined;
    setFailure(problem ?? "");
    return problem;
  };
  const { hint: fileDropHint, dropProps } = useFileDrop({
    disabled: destination.readOnly
      ? "This conversation is read-only"
      : undefined,
    onFiles: attachFiles,
  });
  const [replyTo, setReplyTo] = useComposerField<ChatMessage | null>(
    scope,
    "reply",
    null,
  );
  const composer = useRef<HTMLTextAreaElement>(null);
  const [failure, setFailure] = useState("");
  const [assistantResult, setAssistantResult] = useState("");
  const [assistantRunning, setAssistantRunning] = useState(false);
  const assistantBusy = useRef(false);
  const commandRetry = useRef<{
    text: string;
    chatId: string;
    id: string;
  } | null>(null);
  const { emailAccountId } = useAccount();
  const { setChatId } = useChatCommands();
  const { setOpen, setOpenMobile } = useSidebar();
  const { data: scheduledMessages = [], mutate: refreshScheduled } = useSWR<
    ScheduledMessagePreview[]
  >(
    `/api/user/messages/scheduled?chatId=${encodeURIComponent(destination.id)}`,
    readMessages,
    {
      refreshInterval: 15_000,
    },
  );
  const saveScheduledRow = (saved: ScheduledMessagePreview) =>
    refreshScheduled(
      (previous = []) =>
        [...previous.filter((message) => message.id !== saved.id), saved].sort(
          (a, b) => new Date(a.sendAt).getTime() - new Date(b.sendAt).getTime(),
        ),
      { revalidate: false },
    );
  const menuId = useId();
  const [commandIndex, setCommandIndex] = useState<number | null>(null);
  const [commandsClosed, setCommandsClosed] = useState(false);
  const commandMode = !later && commandText.startsWith("/");
  const candidate =
    commandMode && commandsBook.ready
      ? resolveMessageCommand(commandText, commandsBook.ready.rules)
      : null;
  const commandCaption =
    candidate && candidate.rule.trigger !== "all.slash"
      ? candidate.rule.name
      : "AI command";
  const commands =
    !commandMode || commandsClosed
      ? []
      : matchingMessageCommands(commandText, commandsBook.ready?.rules);
  const selectedCommand = Math.min(
    commandIndex ?? 0,
    Math.max(0, commands.length - 1),
  );
  const [pendingInvite, setPendingInvite] = useState<{
    target: string;
    invite: MessageInviteResult;
  } | null>(null);
  const { outbox, submit } = useMessageOutbox(
    destination.id,
    () => {
      refresh();
      onSent();
    },
    conversation.members,
  );
  const [recalled, setRecalled] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<ChatMessage>();
  const editMessage = useStableCallback((message?: ChatMessage) => {
    setEditing(message);
    if (!message) composer.current?.focus({ preventScroll: true });
  });
  const saveEdit = useStableCallback((message: ChatMessage) => {
    setEditing(undefined);
    updateMessage(message.chatId, message.id, () => message);
    onSent();
  });
  const replyToMessage = useStableCallback((message: ChatMessage) => {
    setSendingVia(message.chatId);
    setReplyTo(message);
    composer.current?.focus();
  });
  const recallMessage = useStableCallback((message: ChatMessage) => {
    setRecalled((previous) =>
      new Set(previous).add(providerKey(message.chatId, message.id)),
    );
  });
  const messages = useMemo(
    () =>
      applyReadReceiptPositions(
        mergeMessageOutbox(history?.items ?? [], outbox),
      ).map((message) =>
        recalled.has(providerKey(message.chatId, message.id))
          ? { ...message, deleted: true, attachments: [], reactions: [] }
          : message,
      ),
    [history?.items, outbox, recalled],
  );
  const forceFollow = useRef(false);
  const scroll = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const preservePosition = usePrependAnchor(scroll, "article[data-message-id]");
  useFocusedConversation(
    conversation.id,
    messages.findLast((message) => !message.outgoing && !message.deleted)?.id,
    scroll,
  );
  // With adjustResize the keyboard changes the log's viewport, even when
  // there are no new messages. Follow it only if the reader was at the end.
  useLayoutEffect(() => {
    const log = scroll.current;
    if (!log || typeof ResizeObserver === "undefined") return;
    let height = log.clientHeight;
    const resize = new ResizeObserver(() => {
      const next = log.clientHeight;
      if (next > 0 && next < height && nearBottom.current)
        log.scrollTop = log.scrollHeight;
      height = next;
    });
    resize.observe(log);
    return () => resize.disconnect();
  }, []);
  const last = messages.at(-1)?.renderKey;
  const previousLast = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const node = scroll.current;
    if (!node) return;
    if (!last || last === previousLast.current) return;
    const follow =
      forceFollow.current || !previousLast.current || nearBottom.current;
    previousLast.current = last;
    forceFollow.current = false;
    if (follow) node.scrollTop = node.scrollHeight;
  }, [last]);
  const editVersion = useRef(0);
  const updateText = (value: string) => {
    editVersion.current++;
    if (draftHeight && !value.includes("\n")) setDraftHeight(0);
    if (literalTrigger && !value.trim()) markLiteral(false);
    setText(value);
    setCommandsClosed(false);
    setCommandIndex(null);
    try {
      persistMessageDraft(conversation.id, value);
    } catch {}
  };
  const appendDraft = (value: string) => {
    const current = later ? text : (composer.current?.value ?? text);
    const next = current ? `${current}\n${value}` : value;
    markLiteral(true);
    updateText(next);
    requestAnimationFrame(() => {
      const field = composer.current;
      if (!field || field.value !== next) return;
      field.focus({ preventScroll: true });
      field.setSelectionRange(next.length, next.length);
      // Show a multiline draft for review without changing the user's saved height.
      if (!compact && next.includes("\n"))
        setDraftHeight(Math.min(144, field.scrollHeight + 2));
      field.scrollTop = field.scrollHeight;
    });
  };
  const mentions = useMessageMentions(
    destination.id,
    text,
    updateText,
    composer,
  );
  const submitAssistant = async (text: string, sameChat: () => boolean) => {
    const command = text.startsWith("/") ? text : `/${text}`;
    const chatId = destination.id;
    const pending = commandRetry.current;
    const requestId =
      pending?.text === command && pending.chatId === chatId
        ? pending.id
        : crypto.randomUUID();
    commandRetry.current = { text: command, chatId, id: requestId };
    const result = await runMessageCommandAction(emailAccountId, {
      command,
      chatId,
      title: conversation.title,
      network: destination.network,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      requestId,
    });
    if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
    commandRetry.current = null;
    if (result.data.scheduled) {
      const { status, sendAt, timezone } = result.data.scheduled;
      if (status === "PENDING" || status === "SENDING") {
        const description = `Scheduled for ${formatScheduledMessageTime(sendAt, timezone)}.`;
        if (sameChat()) setAssistantResult(description);
        else toastInfo({ title: "Message scheduled", description });
      } else if (status === "SUBMITTED") {
        setAssistantResult("The scheduled message was submitted.");
      } else {
        setFailure("This scheduling request is no longer active.");
      }
      refreshScheduled();
    } else if (result.data.answer) {
      if (sameChat()) setAssistantResult(result.data.answer);
      else toastInfo({ title: "AI command", description: result.data.answer });
    }
    if (result.data.assistantChatId) {
      const assistantChatId = result.data.assistantChatId;
      const openChat = () => {
        const showChat = (names: string[]) =>
          names.includes("chat-sidebar") ? names : [...names, "chat-sidebar"];
        setChatId(assistantChatId);
        setOpen(showChat);
        setOpenMobile(showChat);
      };
      if (sameChat()) openChat();
      else
        toastInfo({
          title: "Continue in Chat",
          description: conversation.title,
          action: { label: "Open Chat", onClick: openChat },
        });
    }
  };
  const send = async (
    inlineCommand?: string,
    activation?: { id: string; revision: string; hotkey: boolean },
  ) => {
    if (
      destination.readOnly ||
      (!inlineCommand && !text.trim() && !attachments.length)
    )
      return;
    const activeCommand = inlineCommand ?? commandText;
    let bindings = commandsBook.ready;
    if (activeCommand && !bindings) {
      const version = editVersion.current;
      const field = composer.current;
      try {
        bindings = await commandsBook.load();
      } catch {}
      if (
        field !== composer.current ||
        editVersion.current !== version ||
        field?.dataset.ruleChat !== destination.id
      )
        return;
      if (!bindings) {
        setFailure("Could not load your commands. Your draft is still here.");
        return;
      }
    }
    const rules = bindings?.rules ?? [];
    const hotkey = activation?.hotkey
      ? matchHotkeyRule(activeCommand, rules)
      : undefined;
    const localCommand = hotkey
      ? { rule: hotkey, action: hotkey.actions[0], argument: "" }
      : resolveMessageCommand(activeCommand, rules);
    const config = localCommand
      ? bindings?.owner(localCommand.rule)
      : undefined;
    if (
      activation &&
      (localCommand?.rule.id !== activation.id ||
        activation.revision !== config?.revision)
    ) {
      setFailure("This automation changed. Try the trigger again.");
      return;
    }
    if (localCommand && !localCommand.rule.enabled) {
      setFailure(
        `${localCommand.rule.command ?? localCommand.rule.name} is turned off in Automation.`,
      );
      return;
    }
    if (localCommand) {
      if (!config) {
        setFailure(
          "Could not verify this automation. Your draft is still here.",
        );
        return;
      }
      if (
        replyTo &&
        localCommand.rule.actions.some((a) => a.kind === "messages.later")
      ) {
        setFailure("Remove the quoted reply to schedule a text message.");
        return;
      }
      if (attachments.length) {
        setFailure("Remove attachments before using this command.");
        return;
      }
      if (assistantBusy.current) {
        setFailure("The previous command is still running.");
        return;
      }
      assistantBusy.current = true;
      setAssistantRunning(true);
      setAssistantResult("");
      setFailure("");
      const field = composer.current;
      const input = inlineCommand ? text : "";
      const from = inlineCommand ? (field?.selectionStart ?? input.length) : 0;
      const to = inlineCommand ? (field?.selectionEnd ?? from) : 0;
      if (!inlineCommand) updateText("");
      setCommandsClosed(true);
      field?.focus({ preventScroll: true });
      const version = editVersion.current;
      const sameChat = () =>
        !!field &&
        field === composer.current &&
        field.dataset.ruleChat === destination.id;
      const unchanged = () => {
        if (
          !sameChat() ||
          editVersion.current !== version ||
          field?.value !== input
        )
          return false;
        try {
          return (localStorage.getItem(draftKey) ?? "") === input;
        } catch {
          return true;
        }
      };
      const latest = messages.findLast(
        (m) => !m.deleted && m.chatId === destination.id,
      );
      try {
        const result = await runManualRuleAction({
          domain: triggerDomain(localCommand.rule.trigger),
          origin: "messages",
          id: localCommand.rule.id,
          revision: config.revision,
          selection: {
            chatId: destination.id,
            conversationId: conversation.id,
            messageId: latest?.id,
            text: latest?.text?.slice(0, 16_000),
            input: input.slice(0, 16_000),
            selection: input.slice(from, to).slice(0, 16_000),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
          binding: localCommand.rule.command,
          argument: localCommand.argument,
          requestId: crypto.randomUUID(),
        });
        if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
        const { outputs, message } = result.data;
        const drafts = outputs.filter((o) => o.target === destination.id);
        const inserts = drafts.filter((o) => o.action === "general.input");
        const used: Promise<unknown>[] = [];
        if (inserts.length && unchanged()) {
          const content = inserts.map((o) => o.text).join("\n");
          markLiteral(true);
          updateText(input.slice(0, from) + content + input.slice(to));
          requestAnimationFrame(() => {
            if (sameChat() && editVersion.current === version + 1)
              field?.setSelectionRange(
                from + content.length,
                from + content.length,
              );
          });
          for (const out of inserts)
            used.push(
              consumeRuleDraftAction({
                id: out.id,
                action: "general.input",
                dismiss: false,
              }),
            );
        }
        const schedule = drafts.find(
          (o) => o.action === "messages.later" && o.scheduleId,
        );
        if (schedule?.scheduleId && sameChat() && !later) {
          setLater({
            chatId: schedule.target,
            message: schedule.text,
            command: localCommand.rule.command ?? localCommand.rule.name,
            minutes: schedule.minutes ?? 60,
            ruleRunId: schedule.id,
            scheduleId: schedule.scheduleId,
            keepDraft: !!inlineCommand || !unchanged() || inserts.length > 0,
          });
        }
        const invitation = drafts.find(
          (o) => o.action === "calendars.invite" && o.invite,
        );
        if (invitation?.invite && sameChat() && !pendingInvite) {
          setPendingInvite({
            target: invitation.target,
            invite: invitation.invite,
          });
          used.push(
            consumeRuleDraftAction({
              id: invitation.id,
              action: "calendars.invite",
              dismiss: false,
            }),
          );
        }
        if (sameChat()) setAssistantResult(message);
        const command = outputs.find(
          (o) => o.action === "general.chat" && o.dispatch,
        );
        if (command) await submitAssistant(command.text, sameChat);
        if (
          localCommand.rule.actions.some(
            (action) => action.kind === "messages.send",
          )
        )
          refresh().catch(() => {});
        if (
          localCommand.rule.actions.some(
            (a) =>
              a.kind.startsWith("contacts.") ||
              a.operation?.name.startsWith("contacts."),
          )
        ) {
          mutateCache(
            (key) =>
              typeof key === "string" &&
              (key.includes("/api/user/messages/contacts") ||
                key.includes("/api/user/messages/conversations")),
          ).catch(() => {});
        }
        if (
          localCommand.rule.actions.some((a) =>
            a.operation?.name.startsWith("messages."),
          )
        )
          refreshScheduled().catch(() => {});
        await Promise.allSettled(used);
      } catch (error) {
        const description =
          error instanceof Error ? error.message : "Could not run command.";
        if (sameChat()) setFailure(description);
        else toastError({ description });
        if (!inlineCommand && unchanged()) updateText(activeCommand);
      } finally {
        mutateCache(`${workflowsUrl}?view=drafts`).catch(() => {});
        assistantBusy.current = false;
        setAssistantRunning(false);
      }
      return;
    }
    if (activeCommand.startsWith("/")) {
      if (activeCommand.trim().length > 1)
        setFailure(
          "No automation handles this command. Check Automation → All.",
        );
      return;
    }
    forceFollow.current = true;
    submit(
      text,
      attachments.map(({ file }) => file),
      replyTo,
      mentions.mentions,
    );
    mentions.reset();
    setReplyTo(null);
    updateText("");
    setAttachments([]);
    setFailure("");
  };
  const handleCommand = useEffectEvent((event: Event) => {
    const command = (event as CustomEvent).detail;
    if (typeof command === "string" && command.startsWith("/")) send(command);
    else if (typeof command?.text === "string" && command.activation?.id) {
      command.accepted = !destination.readOnly && !later;
      if (command.accepted) send(command.text, command.activation);
    }
  });
  useEffect(() => {
    const field = composer.current;
    const onCommand = (e: Event) => handleCommand(e);
    field?.addEventListener(inlineMessageCommandEvent, onCommand);
    return () =>
      field?.removeEventListener(inlineMessageCommandEvent, onCommand);
  }, []);
  return (
    <div
      {...dropProps}
      className="conversation-theme relative flex h-full min-h-0 flex-col bg-background text-foreground"
      data-message-network={conversation.network}
      data-rule-source="messages"
      data-rule-item={JSON.stringify({
        chatId: destination.id,
        conversationId: conversation.id,
        title: conversation.title,
        network: destination.network,
      })}
      data-command-context={JSON.stringify({
        tab: "messages",
        chatId: destination.id,
        accountId: destination.accountId,
        title: conversation.title,
        network: destination.network,
      })}
      style={{
        ...conversationTheme(destination.network),
        ...(conversation.members
          ? {
              backgroundImage: conversationGradient(
                conversation.members,
                destination.network,
              ),
            }
          : {}),
      }}
    >
      <FileDropHint hint={fileDropHint} />
      {compactHeader ?? (
        <header className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
          <Button
            variant="ghost"
            size="icon"
            data-mobile-back
            aria-label="Back to conversations"
            className="size-11 shrink-0 md:hidden"
            onClick={onBack}
          >
            <ArrowLeft className="size-4" />
          </Button>
          <div className="min-w-0 flex-1">
            <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
              <ConversationPresence
                conversation={conversation}
                statuses={statuses}
              />
              <span className="truncate">{conversation.title}</span>
            </h2>
            <p className="truncate text-xs text-muted-foreground">
              {networkName(conversation.network)} · {conversation.account}
              {conversation.group ? " · Group" : ""}
              {!conversation.members?.length &&
                (conversation.id.endsWith(":messaging.localhost")
                  ? " · Direct"
                  : " · Beeper")}
            </p>
          </div>
        </header>
      )}
      {(olderError || (refreshError && history)) && (
        <WorkspaceAlert
          id={`message-history:${conversation.id}`}
          title={`Messages · ${conversation.title}`}
          description={olderError || refreshError}
        />
      )}
      <div
        ref={scroll}
        role="log"
        aria-label="Conversation messages"
        className={
          compact
            ? "min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2"
            : "min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
        }
        onScroll={(event) => {
          const node = event.currentTarget;
          nearBottom.current =
            node.scrollHeight - node.scrollTop - node.clientHeight < 180;
        }}
      >
        <ScrollPreload
          edge="top"
          next={history?.olderCursor}
          busy={loadingOlder}
          onLoad={() => loadOlder(preservePosition)}
        />
        <LoadingContent
          loading={!history && !refreshError && !messages.length}
          error={
            refreshError && !history && !messages.length
              ? { error: refreshError }
              : undefined
          }
        >
          <ConversationTranscript
            messages={messages}
            members={conversation.members}
            network={conversation.network}
            scroll={scroll}
            editing={editing}
            allowedReactions={history?.allowedReactions}
            onEdit={editMessage}
            onSaved={saveEdit}
            onReply={replyToMessage}
            onRecalled={recallMessage}
            onForward={onForward}
            updateMessage={updateMessage}
          />
        </LoadingContent>
      </div>
      <div
        data-message-composer=""
        className={
          compact
            ? "relative shrink-0 border-t bg-background p-1.5"
            : "relative shrink-0 border-t bg-background p-3"
        }
      >
        <div className="contents" data-message-extras="">
          {later && (
            <MessageLaterDialog
              chatId={later.chatId}
              recipient={laterRecipient}
              initialText={later.message}
              defaultMinutes={later.minutes}
              conversationId={conversation.id}
              ruleRunId={later.ruleRunId}
              scheduleId={later.scheduleId}
              onMessageChange={(message) =>
                !later.keepDraft &&
                updateText(
                  message ? `${later.command} ${message}` : later.command,
                )
              }
              onCancel={(message) => {
                setLater(null);
                if (!later.keepDraft) {
                  updateText(
                    message ? `${later.command} ${message}` : later.command,
                  );
                  consumeRuleDraftAction({
                    id: later.ruleRunId,
                    action: "messages.later",
                    dismiss: true,
                  })
                    .finally(() => mutateCache(`${workflowsUrl}?view=drafts`))
                    .catch(() => {});
                }
                setCommandsClosed(true);
                requestAnimationFrame(() => composer.current?.focus());
              }}
              onScheduled={(saved) => {
                if (later.ruleRunId)
                  mutateCache(`${workflowsUrl}?view=drafts`).catch(() => {});
                if (!later.keepDraft) updateText("");
                setLater(null);
                saveScheduledRow(saved);
                if (!window.matchMedia("(hover: none)").matches)
                  requestAnimationFrame(() => composer.current?.focus());
              }}
            />
          )}
          {assistantRunning && (
            <div
              role="progressbar"
              aria-label="Running command"
              aria-valuetext="In progress"
              className="message-command-progress"
            >
              <span />
            </div>
          )}
          <RuleDraftStrip
            domain="messages"
            target={destination.id}
            alternatives={
              text || attachments.length || replyTo
                ? undefined
                : conversation.members
            }
            disabled={destination.readOnly || !!later}
            label={text ? "Append to draft" : "Use draft"}
            onUse={(draft) => {
              if (draft.invite && pendingInvite)
                throw new Error("Finish the current invitation first.");
              if (draft.target !== destination.id) setSendingVia(draft.target);
              if (draft.invite) {
                setPendingInvite({
                  target: draft.target,
                  invite: draft.invite,
                });
                return;
              }
              if (draft.action === "messages.later" && draft.scheduleId) {
                setLater({
                  chatId: draft.target,
                  command: "",
                  message: draft.text,
                  minutes: draft.minutes ?? 60,
                  keepDraft: true,
                  ruleRunId: draft.id,
                  scheduleId: draft.scheduleId,
                });
                return false;
              }
              appendDraft(draft.text);
            }}
          />
          {scheduledMessages.length > 0 && (
            <ul
              aria-label="Scheduled messages"
              className="mb-1.5 max-h-28 divide-y overflow-y-auto rounded-md border text-[11px] leading-tight text-muted-foreground"
            >
              {scheduledMessages.map((message) => (
                <ScheduledMessageRow
                  key={message.id}
                  conversationId={conversation.id}
                  chatId={destination.id}
                  message={message}
                  onSave={saveScheduledRow}
                  onRefresh={() => {
                    refreshScheduled();
                  }}
                  onRemove={(id, sent) => {
                    refreshScheduled(
                      (previous = []) =>
                        previous.filter((item) => item.id !== id),
                      { revalidate: false },
                    );
                    if (sent) {
                      refresh();
                      onSent();
                    }
                  }}
                />
              ))}
            </ul>
          )}
          {!compact && (
            <div
              role="separator"
              aria-label="Resize message input"
              aria-orientation="horizontal"
              aria-valuemin={40}
              aria-valuemax={360}
              aria-valuenow={composerHeight}
              tabIndex={0}
              className="absolute -top-1 left-0 z-10 h-2 w-full cursor-row-resize touch-none hover:bg-muted-foreground/20 focus-visible:bg-muted-foreground/20 focus-visible:outline-none"
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.preventDefault();
                composerDrag.current = {
                  y: event.clientY,
                  height: composerHeight,
                };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (composerDrag.current)
                  resizeComposer(
                    composerDrag.current.height +
                      composerDrag.current.y -
                      event.clientY,
                  );
              }}
              onPointerUp={(event) => {
                composerDrag.current = null;
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  event.currentTarget.releasePointerCapture(event.pointerId);
              }}
              onLostPointerCapture={() => {
                composerDrag.current = null;
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                  event.preventDefault();
                  event.stopPropagation();
                  resizeComposer(
                    composerHeight + (event.key === "ArrowUp" ? 8 : -8),
                  );
                }
              }}
            />
          )}
          {!later && pendingInvite?.target === destination.id && (
            <MessageInvitation
              invite={pendingInvite.invite}
              onDraft={appendDraft}
              onDismiss={() => setPendingInvite(null)}
            />
          )}
          {failure && (
            <p role="alert" className="mb-2 text-xs text-destructive">
              {failure}
            </p>
          )}
          {replyTo && (
            <div
              role="status"
              aria-label="Replying to message"
              className="mb-2 flex min-w-0 items-center gap-2 border-l-2 border-muted-foreground/50 bg-muted/40 px-2 py-1 text-xs text-muted-foreground"
            >
              <div className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  Replying to {replyTo.outgoing ? "You" : replyTo.sender}
                </span>
                <span className="block truncate">
                  {replyTo.text || "Attachment"}
                </span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="size-6 shrink-0"
                aria-label="Cancel reply"
                onClick={() => {
                  setReplyTo(null);
                  composer.current?.focus();
                }}
              >
                <X className="size-3" />
              </Button>
            </div>
          )}
          {attachments.length > 0 && (
            <div className="flex max-h-36 flex-wrap gap-x-3 overflow-y-auto px-1 pt-1">
              {attachments.map(({ id, file }) => (
                <PendingMessageAttachment
                  key={id}
                  file={file}
                  onRemove={() =>
                    setAttachments((current) =>
                      current.filter((attachment) => attachment.id !== id),
                    )
                  }
                />
              ))}
            </div>
          )}
        </div>
        <div
          data-message-input-row=""
          className={
            compact
              ? "relative flex items-stretch gap-1"
              : "relative flex items-stretch gap-2"
          }
          style={compact ? undefined : { height: composerHeight }}
        >
          {!assistantRunning && assistantResult && (
            <p
              role="status"
              className="absolute bottom-full left-0 right-0 mb-1 rounded border bg-background p-2 text-xs text-muted-foreground"
            >
              {assistantResult}
            </p>
          )}
          {commands.length > 0 && (
            <div
              id={menuId}
              role="listbox"
              aria-label="Message commands"
              className="absolute bottom-full inset-x-0 md:inset-x-12 z-30 mb-2 max-h-[min(50dvh,20rem)] overflow-y-auto rounded-md border bg-popover p-1 shadow-lg"
            >
              {commands.map((item, index) => (
                <button
                  key={item.command}
                  id={`${menuId}-${index}`}
                  type="button"
                  role="option"
                  aria-selected={index === selectedCommand}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    updateText(item.command);
                    setCommandsClosed(true);
                    composer.current?.focus();
                  }}
                  className={`flex w-full items-center gap-3 rounded px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground ${index === selectedCommand ? "bg-accent text-accent-foreground" : "text-muted-foreground"}`}
                >
                  <span className="font-medium">{item.command}</span>
                  <span className="text-xs text-muted-foreground">
                    {item.description}
                  </span>
                </button>
              ))}
            </div>
          )}
          <MessageMentionPicker value={mentions} />
          {conversation.members && (
            <select
              aria-label="Send via"
              className="ui-field h-full w-20 shrink-0 pl-2 text-xs md:w-28"
              value={destination.id}
              onChange={(event) => {
                setSendingVia(event.target.value);
                setReplyTo(null);
              }}
            >
              {conversation.members.map((member) => (
                <option key={member.id} value={member.id}>
                  {networkName(member.network)}
                  {conversation.members!.filter(
                    (item) =>
                      networkName(item.network) === networkName(member.network),
                  ).length > 1
                    ? ` · ${member.account}`
                    : ""}
                </option>
              ))}
            </select>
          )}
          <label
            className={`inline-flex h-full w-10 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground ${destination.readOnly ? "pointer-events-none opacity-40" : "hover:bg-muted"}`}
            title="Attach files"
          >
            <Paperclip className="size-4" />
            <input
              type="file"
              multiple
              aria-label="Attach message files"
              className="sr-only"
              disabled={destination.readOnly}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (files.length) attachFiles(files);
              }}
            />
          </label>
          <div
            data-message-composer=""
            data-command-active={commandMode || undefined}
            className={
              commandMode
                ? "ui-field flex min-h-0 min-w-0 flex-1 flex-col items-start justify-center gap-px px-2 py-0.5 focus-within:ring-1 focus-within:ring-ring"
                : "contents"
            }
            onMouseDown={(event) => {
              if (event.target !== event.currentTarget) return;
              event.preventDefault();
              composer.current?.focus();
            }}
          >
            <textarea
              data-slash-native
              ref={composer}
              data-rule-chat={destination.id}
              aria-label="Reply to conversation"
              enterKeyHint="send"
              placeholder={
                destination.readOnly
                  ? "Read-only conversation"
                  : "Write a message…"
              }
              value={later ? "" : text}
              aria-autocomplete="list"
              aria-controls={
                mentions.visible
                  ? "message-mention-menu"
                  : commands.length
                    ? menuId
                    : undefined
              }
              aria-activedescendant={
                mentions.visible && mentions.candidates.length
                  ? `message-mention-${mentions.selected}`
                  : commands.length
                    ? `${menuId}-${selectedCommand}`
                    : undefined
              }
              rows={1}
              disabled={destination.readOnly}
              onPaste={(event) => {
                if (destination.readOnly) return;
                if (
                  !event.currentTarget.value
                    .slice(0, event.currentTarget.selectionStart)
                    .trim() &&
                  event.clipboardData.getData("text/plain").trim() &&
                  !event.clipboardData.files.length
                )
                  markLiteral(true);
                const files = Array.from(event.clipboardData.files).filter(
                  (file) => file.type.startsWith("image/"),
                );
                if (!files.length) {
                  for (const item of event.clipboardData.items) {
                    if (item.kind !== "file" || !item.type.startsWith("image/"))
                      continue;
                    const file = item.getAsFile();
                    if (file) files.push(file);
                  }
                }
                if (!files.length) return;
                event.preventDefault();
                attachFiles(files);
              }}
              onChange={(event) => {
                // Android keyboards often only emit an input event for slash.
                // A pasted or generated slash must remain literal.
                const input = event.nativeEvent as InputEvent;
                if (
                  literalTrigger &&
                  (input.inputType === "insertText" ||
                    input.inputType === "insertCompositionText") &&
                  input.data === "/" &&
                  event.target.value
                    .slice(0, event.target.selectionStart)
                    .trim() === "/"
                )
                  markLiteral(false);
                mentions.change(
                  event.target.value,
                  event.target.selectionStart,
                );
              }}
              onSelect={(event) =>
                mentions.setCaret(
                  event.currentTarget.selectionStart ===
                    event.currentTarget.selectionEnd
                    ? event.currentTarget.selectionStart
                    : -1,
                )
              }
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.nativeEvent.isComposing) return;
                if (
                  literalTrigger &&
                  event.key === "/" &&
                  slashAtBoundary(event.currentTarget)
                )
                  markLiteral(false);
                if (mentions.handleKeyDown(event)) return;
                if (commands.length) {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    const next =
                      (selectedCommand +
                        (event.key === "ArrowDown" ? 1 : commands.length - 1)) %
                      commands.length;
                    setCommandIndex(next);
                    document
                      .getElementById(`${menuId}-${next}`)
                      ?.scrollIntoView({ block: "nearest" });
                    return;
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setCommandsClosed(true);
                    return;
                  }
                  if (
                    !event.shiftKey &&
                    (event.key === "Tab" || event.key === "Enter")
                  ) {
                    const command = commands[selectedCommand].command;
                    const complete =
                      event.key === "Tab" ||
                      (commandIndex !== null &&
                        normalizeText(commandText) !== normalizeText(command));
                    if (complete) {
                      event.preventDefault();
                      updateText(command);
                      setCommandsClosed(true);
                      return;
                    }
                    // Enter on a typed prefix submits the actual input. Only
                    // an intentional menu selection can complete a suggestion.
                  }
                }
                if (
                  compact &&
                  event.key === "Escape" &&
                  !event.defaultPrevented
                ) {
                  event.preventDefault();
                  if (replyTo) setReplyTo(null);
                  else onBack();
                  return;
                }
                if (
                  event.key === "ArrowUp" &&
                  !event.altKey &&
                  !event.ctrlKey &&
                  !event.metaKey &&
                  !event.shiftKey &&
                  !event.currentTarget.value &&
                  !attachments.length &&
                  !replyTo &&
                  !editing
                ) {
                  const latestEditable = messages.findLast(
                    (message) =>
                      message.outgoing && message.canEdit && !message.deleted,
                  );
                  if (latestEditable) {
                    event.preventDefault();
                    setEditing(latestEditable);
                  }
                  return;
                }
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  send();
                }
              }}
              className={
                commandMode
                  ? "resize-none"
                  : "ui-field h-full min-h-0 flex-1 resize-none py-2"
              }
              style={
                commandMode
                  ? {
                      ...commandChip,
                      fieldSizing: "content",
                      background:
                        "color-mix(in srgb, currentColor 12%, transparent)",
                      height: "auto",
                      minWidth: "2.4ch",
                      maxHeight: "100%",
                      lineHeight: "18px",
                      fontSize: "inherit",
                      scrollbarWidth: "thin",
                    }
                  : undefined
              }
            />
            {commandMode && <CommandCaption inline label={commandCaption} />}
          </div>
          <Button
            size="icon"
            aria-label={commandMode ? "Run command" : "Send message"}
            className="h-full w-10 shrink-0"
            disabled={
              destination.readOnly ||
              (!text.trim() && !attachments.length) ||
              (commandMode && (commandText.trim() === "/" || assistantRunning))
            }
            onClick={() => send()}
          >
            <Send className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
