"use client";
import { inlineCommand as runsInComposer } from "@/utils/automation/workspace";
import { RuleDraftStrip } from "@/components/RuleDraftStrip";

import { PendingMessageAttachment } from "./PendingMessageAttachment";
import { MessageLaterDialog } from "./MessageLaterDialog";
import { ScheduledMessageRow } from "./ScheduledMessageRow";
import { MessageInviteDialog } from "./MessageInviteDialog";
import { prepareMessageInviteAction } from "@/utils/actions/message-invite";
import { addMessageContactsAction } from "@/utils/actions/message-add-contacts";
import {
  matchingMessageCommands,
  resolveMessageCommand,
} from "@/utils/messages/commands";
import {
  draftConversationReplyAction,
  runMessageCommandAction,
} from "@/utils/actions/message-command";
import { useWorkflows, workflowsUrl } from "@/hooks/useWorkflows";
import { matchHotkeyRule, normalizeText } from "@/utils/automation/activation";
import { runManualRuleAction } from "@/utils/actions/workspace-rules";
import { useChat } from "@/providers/ChatProvider";
import { useAccount } from "@/providers/EmailAccountProvider";
import { useSidebar } from "@/components/ui/sidebar";
import { toastError, toastInfo } from "@/components/Toast";
import { FileDropHint, useFileDrop } from "@/components/FileDropHint";
import type { PreparedMessageInvite } from "@/utils/messages/invite";
import type { ScheduledMessagePreview } from "@/utils/messages/later-time";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import useSWR, { useSWRConfig } from "swr";
import { MessageMedia } from "./MessageMedia";
import {
  networkHue as hue,
  networkName,
  networkColor,
} from "@/utils/beeper/network";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock3,
  CircleAlert,
  Paperclip,
  Send,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadingContent } from "@/components/LoadingContent";
import { getActionErrorMessage } from "@/utils/error";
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
  messageDelivery,
} from "@/utils/beeper/message-delivery";
import { useMessageOutbox } from "./useMessageOutbox";
import { MessageActions } from "./MessageActions";
import { MessageEditor } from "./MessageEditor";
import {
  MessageMentionPicker,
  useMessageMentions,
} from "./MessageMentionPicker";
import { canForwardMessage } from "@/utils/beeper/message-forward";
import { MessageText, MessageLinkCards } from "./MessageLinks";
import { messagePreviewLinks } from "@/utils/beeper/message-links";
import { useFocusedConversation } from "@/hooks/useFocusedConversation";
import { conversationHistoryScope } from "@/utils/messages/conversation-groups";
import { readMessages } from "./read-messages";
import type { RoomPresence } from "@/utils/messages/presence";
import { ConversationPresence } from "./ConversationPresence";
import {
  messageDisplayTime,
  formatScheduledMessageTime,
} from "@/utils/messages/display-time";

export function ConversationThread({
  conversation,
  statuses,
  onBack,
  onSent,
  onForward,
}: {
  conversation: Conversation;
  statuses?: RoomPresence;
  onBack: () => void;
  onSent: () => void;
  onForward: (message: ChatMessage) => void;
}) {
  const [sendingVia, setSendingVia] = useState(conversation.id);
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
    conversationHistoryScope(conversation),
    readMessages<MessagePage>,
  );
  const draftKey = messageDraftPrefix + conversation.id;
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(draftKey) || "";
    } catch {
      return "";
    }
  });
  const literalKey = `1a2o-literal-slash:${conversation.id}`;
  const [literalTrigger, setLiteralTrigger] = useState(() => {
    try {
      return !!localStorage.getItem(literalKey);
    } catch {
      return false;
    }
  });
  const markLiteral = (literal: boolean) => {
    setLiteralTrigger(literal);
    try {
      if (literal) localStorage.setItem(literalKey, "1");
      else localStorage.removeItem(literalKey);
    } catch {}
  };
  const { mutate: mutateCache } = useSWRConfig();
  const { data: workflows, mutate: reloadCommands } = useWorkflows("messages");
  const commandText = literalTrigger ? "" : leadingCommand(text) || text;
  const [composerHeight, setComposerHeight] = useState(() => {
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
  const composerDrag = useRef<{ y: number; height: number } | null>(null);
  const resizeComposer = (height: number) => {
    const next = Math.round(
      Math.max(
        40,
        Math.min(Math.min(360, Math.max(40, window.innerHeight * 0.5)), height),
      ),
    );
    setComposerHeight(next);
    try {
      localStorage.setItem("inbox-zero-message-composer-height", String(next));
    } catch {}
  };
  const [later, setLater] = useState<{
    chatId: string;
    message: string;
    keepDraft: boolean;
    ruleRunId?: string;
    scheduleId?: string;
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
  const draftLock = useRef(false);
  const { data: replyDraft, mutate: setReplyDraft } = useSWR<{
    pending?: boolean;
    saved?: string;
    suggestion?: string;
    error?: string;
  }>(["message-reply-draft", conversation.id], null);
  const [attachments, setAttachments] = useState<{ id: string; file: File }[]>(
    [],
  );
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
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const [failure, setFailure] = useState("");
  const [preparingInvite, setPreparingInvite] = useState(false);
  const [addingContacts, setAddingContacts] = useState(false);
  const addingContactsRef = useRef(false);
  const [contactResult, setContactResult] = useState("");
  const [assistantResult, setAssistantResult] = useState("");
  const [assistantRunning, setAssistantRunning] = useState(false);
  const assistantBusy = useRef(false);
  const commandRetry = useRef<{
    text: string;
    chatId: string;
    id: string;
  } | null>(null);
  const { emailAccountId } = useAccount();
  const { setChatId } = useChat();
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
  const [commandIndex, setCommandIndex] = useState(0);
  const [commandsClosed, setCommandsClosed] = useState(false);
  const commands = commandsClosed
    ? []
    : matchingMessageCommands(commandText, workflows?.rules);
  const selectedCommand = Math.min(
    commandIndex,
    Math.max(0, commands.length - 1),
  );
  const invitePreparation = useRef(false);
  const [inviteDraft, setInviteDraft] = useState<PreparedMessageInvite | null>(
    null,
  );
  const [reviewingInvite, setReviewingInvite] = useState(false);
  const [emailRequestDraft, setEmailRequestDraft] = useState<string | null>(
    null,
  );
  const { outbox, submit } = useMessageOutbox(
    destination.id,
    () => {
      refresh();
      onSent();
    },
    conversation.members?.map((member) => member.id),
  );
  const [recalled, setRecalled] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<ChatMessage>();
  const messages = useMemo(
    () =>
      applyReadReceiptPositions(
        mergeMessageOutbox(history?.items ?? [], outbox),
      ).map((message) =>
        recalled.has(`${message.chatId}:${message.id}`)
          ? { ...message, deleted: true, attachments: [], reactions: [] }
          : message,
      ),
    [history?.items, outbox, recalled],
  );
  const forceFollow = useRef(false);
  const scroll = useRef<HTMLDivElement>(null);
  const olderTrigger = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const olderAnchor = useRef<{ element: HTMLElement; top: number } | null>(
    null,
  );
  const showOlder = useCallback(() => {
    loadOlder(() => {
      const node = scroll.current;
      if (!node) return;
      const top = node.getBoundingClientRect().top;
      for (const element of node.querySelectorAll<HTMLElement>(
        "article[data-message-id]",
      )) {
        const rect = element.getBoundingClientRect();
        if (rect.bottom > top) {
          olderAnchor.current = { element, top: rect.top };
          break;
        }
      }
    });
  }, [loadOlder]);
  const hasOlder = Boolean(history?.olderCursor);
  useEffect(() => {
    const node = scroll.current;
    const trigger = olderTrigger.current;
    if (!node || !trigger || !hasOlder || olderError || loadingOlder) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) showOlder();
      },
      { root: node, rootMargin: "120px 0px 0px" },
    );
    observer.observe(trigger);
    return () => observer.disconnect();
  }, [hasOlder, loadingOlder, olderError, showOlder]);
  useFocusedConversation(
    conversation.id,
    messages.findLast((message) => !message.outgoing && !message.deleted)?.id,
    scroll,
  );
  const last = messages.at(-1)?.renderKey;
  const previousLast = useRef<string | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Older pages can shift the scroll anchor without changing the final message.
  useLayoutEffect(() => {
    const node = scroll.current;
    if (!node) return;
    const anchor = olderAnchor.current;
    olderAnchor.current = null;
    if (anchor?.element.isConnected)
      node.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top;
    if (!last || last === previousLast.current) return;
    const follow =
      forceFollow.current || !previousLast.current || nearBottom.current;
    previousLast.current = last;
    forceFollow.current = false;
    if (follow) node.scrollTop = node.scrollHeight;
  }, [history, last]);
  const updateText = (value: string) => {
    if (literalTrigger && !value.trim()) markLiteral(false);
    setText(value);
    setCommandsClosed(false);
    setCommandIndex(0);
    try {
      persistMessageDraft(conversation.id, value);
    } catch {}
  };
  const mentions = useMessageMentions(
    destination.id,
    text,
    updateText,
    composer,
  );
  useEffect(() => {
    // A request may finish after this thread was closed and reopened.
    if (!replyDraft?.saved || composer.current?.value) return;
    try {
      if (localStorage.getItem(draftKey) === replyDraft.saved) {
        setLiteralTrigger(!!localStorage.getItem(literalKey));
        setText(replyDraft.saved);
      }
    } catch {}
  }, [replyDraft?.saved, draftKey, literalKey]);
  async function draftReply(
    requirements: string,
    command: string,
    keepDraft: boolean,
    binding: string,
  ) {
    if (draftLock.current || replyDraft?.pending) return;
    draftLock.current = true;
    if (!keepDraft) updateText("");
    setFailure("");
    setAssistantResult("");
    setContactResult("");
    composer.current?.focus();
    setReplyDraft({ pending: true }, false);
    let value = command;
    let errorMessage = "";
    try {
      const result = await draftConversationReplyAction({
        chatId: conversation.id,
        requirements,
        command: binding,
      });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      value = result.data.text;
    } catch (e) {
      errorMessage =
        e instanceof Error ? e.message : "Could not draft a reply.";
    }
    try {
      let saved = false;
      if (!composer.current?.value && !localStorage.getItem(draftKey)) {
        if (!errorMessage) markLiteral(true);
        if (composer.current) updateText(value);
        else persistMessageDraft(conversation.id, value);
        saved = true;
      }
      await setReplyDraft(
        saved
          ? { saved: value, error: errorMessage }
          : { suggestion: value, error: errorMessage },
        false,
      );
    } catch {
      await setReplyDraft({ suggestion: value, error: errorMessage }, false);
    } finally {
      draftLock.current = false;
    }
  }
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
    let config = workflows;
    if (activeCommand && !config) {
      try {
        config = await reloadCommands();
      } catch {}
      if (!config) {
        setFailure("Could not load your commands. Your draft is still here.");
        return;
      }
    }
    const hotkey = activation?.hotkey
      ? matchHotkeyRule(activeCommand, config?.rules ?? [])
      : undefined;
    const localCommand = hotkey
      ? { rule: hotkey, action: hotkey.actions[0], argument: "" }
      : resolveMessageCommand(activeCommand, config?.rules);
    if (
      activation &&
      (localCommand?.rule.id !== activation.id ||
        activation.revision !== config?.revision)
    ) {
      setFailure("This rule changed. Try the trigger again.");
      return;
    }
    if (localCommand && !localCommand.rule.enabled) {
      setFailure(`${localCommand.rule.command} is turned off in Rules.`);
      return;
    }
    if (localCommand) {
      const kind = runsInComposer(localCommand.rule)
        ? localCommand.action.kind
        : null;
      if (kind === "messages.later") {
        if (attachments.length || replyTo) {
          setFailure(
            "Remove attachments or the quoted reply to schedule a text message.",
          );
          return;
        }
        setFailure("");
        setAssistantResult("");
        setCommandsClosed(true);
        setLater({
          chatId: destination.id,
          message: localCommand.argument || localCommand.action.text || "",
          command: localCommand.rule.command!,
          minutes: localCommand.action.minutes ?? 60,
          keepDraft: !!inlineCommand,
        });
        return;
      }
      if (kind === "messages.reply") {
        await draftReply(
          localCommand.argument,
          activeCommand,
          !!inlineCommand,
          localCommand.rule.command!,
        );
        return;
      }
      if (kind === "contacts.extract") {
        if (attachments.length) {
          setFailure(
            "Remove attachments before using " +
              localCommand.rule.command +
              ".",
          );
          return;
        }
        if (!inlineCommand) updateText("");
        composer.current?.focus();
        if (addingContactsRef.current) return;
        addingContactsRef.current = true;
        setAddingContacts(true);
        setContactResult("");
        setFailure("");
        setCommandsClosed(true);
        try {
          const result = await addMessageContactsAction({
            command: localCommand.rule.command,
            chatId: destination.id,
          });
          if (!result?.data)
            throw new Error(getActionErrorMessage(result ?? {}));
          const { created, updated, warnings, lines, profiles } = result.data;
          setContactResult(
            `${created} new, ${updated} updated contacts from ${lines} lines.${!created && !updated ? (profiles ? " Participant contact information is already saved." : " No new attributable contact details found.") : ""}${warnings.length ? ` ${warnings.join(" ")}` : ""}`,
          );
          await mutateCache("/api/user/messages/contacts").catch(() => {});
          await mutateCache(
            (key) =>
              typeof key === "string" &&
              key.includes("/api/user/messages/conversations"),
          ).catch(() => {});
        } catch (error) {
          setFailure(
            error instanceof Error
              ? error.message
              : "Could not add contact information.",
          );
        } finally {
          addingContactsRef.current = false;
          setAddingContacts(false);
        }
        return;
      }
      if (kind === "calendars.invite") {
        if (attachments.length) {
          setFailure(
            "Remove attachments before using " +
              localCommand.rule.command +
              ".",
          );
          return;
        }
        if (!inlineCommand) updateText("");
        composer.current?.focus();
        if (invitePreparation.current) return;
        invitePreparation.current = true;
        setPreparingInvite(true);
        setFailure("");
        try {
          const result = await prepareMessageInviteAction({
            command: localCommand.rule.command,
            chatId: destination.id,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          });
          if (!result?.data)
            throw new Error(getActionErrorMessage(result ?? {}));
          if (result.data.kind === "email_request") {
            setEmailRequestDraft(result.data.text);
          } else {
            setInviteDraft(result.data.proposal);
            setReviewingInvite(false);
          }
        } catch (error) {
          setFailure(
            error instanceof Error
              ? error.message
              : "Could not prepare the invitation.",
          );
        } finally {
          invitePreparation.current = false;
          setPreparingInvite(false);
        }
        return;
      }
      if (attachments.length) {
        setFailure("Remove attachments before using this command.");
        return;
      }
      if (assistantBusy.current) return;
      assistantBusy.current = true;
      setAssistantRunning(true);
      setCommandsClosed(true);
      setFailure("");
      if (!inlineCommand) updateText("");
      composer.current?.focus();
      try {
        const result = await runManualRuleAction({
          domain: "messages",
          id: localCommand.rule.id,
          revision: config!.revision,
          selection: { chatId: destination.id },
          binding: localCommand.rule.command!,
          argument: localCommand.argument,
          requestId: crypto.randomUUID(),
        });
        if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
        setAssistantResult(result.data.message);
        mutateCache(`${workflowsUrl}?view=drafts`).catch(() => {});
      } catch (error) {
        setFailure(
          error instanceof Error ? error.message : "Could not run command.",
        );
        if (!inlineCommand && composer.current && !composer.current.value)
          updateText(activeCommand);
      } finally {
        assistantBusy.current = false;
        setAssistantRunning(false);
      }
      return;
    }
    if (activeCommand.startsWith("/")) {
      if (attachments.length) {
        setFailure("Remove attachments before using an AI command.");
        return;
      }
      if (assistantBusy.current) {
        setFailure("The previous AI command is still running.");
        return;
      }
      if (activeCommand.trim().length <= 1) return;
      const command = activeCommand;
      const chatId = destination.id;
      const pending = commandRetry.current;
      const requestId =
        pending?.text === command && pending.chatId === chatId
          ? pending.id
          : crypto.randomUUID();
      commandRetry.current = { text: command, chatId, id: requestId };
      assistantBusy.current = true;
      setAssistantRunning(true);
      setAssistantResult("");
      setContactResult("");
      setFailure("");
      if (!inlineCommand) updateText("");
      composer.current?.focus();
      try {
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
            if (composer.current) setAssistantResult(description);
            else toastInfo({ title: "Message scheduled", description });
          } else if (status === "SUBMITTED") {
            setAssistantResult("The scheduled message was submitted.");
          } else {
            setFailure("This scheduling request is no longer active.");
          }
          refreshScheduled();
        } else if (result.data.answer) {
          if (composer.current) setAssistantResult(result.data.answer);
          else
            toastInfo({ title: "AI command", description: result.data.answer });
        }
        if (result.data.assistantChatId) {
          const assistantChatId = result.data.assistantChatId;
          const openChat = () => {
            const showChat = (names: string[]) =>
              names.includes("chat-sidebar")
                ? names
                : [...names, "chat-sidebar"];
            setChatId(assistantChatId);
            setOpen(showChat);
            setOpenMobile(showChat);
          };
          if (composer.current) openChat();
          else
            toastInfo({
              title: "Continue in Chat",
              description: conversation.title,
              action: { label: "Open Chat", onClick: openChat },
            });
        }
      } catch (error) {
        const description =
          error instanceof Error
            ? error.message
            : "The AI command could not finish.";
        if (composer.current) setFailure(description);
        else toastError({ title: "AI command", description });
        try {
          if (!localStorage.getItem(messageDraftPrefix + conversation.id)) {
            if (composer.current) updateText(command);
            else persistMessageDraft(conversation.id, command);
          }
        } catch {}
      } finally {
        assistantBusy.current = false;
        setAssistantRunning(false);
      }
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
      className="relative flex h-full min-h-0 flex-col bg-background"
      data-message-network={conversation.network}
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
      {inviteDraft && reviewingInvite && (
        <MessageInviteDialog
          proposal={inviteDraft}
          onClose={() => {
            setInviteDraft(null);
            setReviewingInvite(false);
          }}
        />
      )}
      <header className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Back to conversations"
          className="md:hidden"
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
      {refreshError && history && (
        <div className="shrink-0 border-b px-3 py-1 text-xs text-muted-foreground">
          Could not refresh messages. Retrying automatically.
        </div>
      )}
      <div
        ref={scroll}
        role="log"
        aria-label="Conversation messages"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 [overflow-anchor:none]"
        onScroll={(event) => {
          const node = event.currentTarget;
          nearBottom.current =
            node.scrollHeight - node.scrollTop - node.clientHeight < 180;
        }}
      >
        {hasOlder && (
          <div ref={olderTrigger}>
            <Button
              variant="ghost"
              className="w-full"
              disabled={loadingOlder}
              onClick={showOlder}
            >
              {loadingOlder
                ? "Loading older messages…"
                : olderError
                  ? "Retry loading older messages"
                  : "Load older messages"}
            </Button>
            {olderError && (
              <p
                role="status"
                className="text-center text-xs text-muted-foreground"
              >
                {olderError}
              </p>
            )}
          </div>
        )}
        <LoadingContent
          loading={!history && !refreshError && !messages.length}
          error={
            refreshError && !history && !messages.length
              ? { error: refreshError }
              : undefined
          }
        >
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
                className={`group/message relative w-fit max-w-[92%] rounded-lg border text-sm ${mediaOnly ? "p-0" : "px-3 py-2"} ${message.outgoing ? "ml-auto bg-muted/60" : "mr-auto bg-background/70"}`}
                style={{
                  ...conversationTheme(
                    conversation.members?.find(
                      (member) => member.id === message.chatId,
                    )?.network ?? conversation.network,
                  ),
                  ...(!message.deleted &&
                  (message.canReact ||
                    message.canRecall ||
                    message.canReply ||
                    message.canEdit ||
                    canForwardMessage(message))
                    ? { maxWidth: "min(92%, calc(100% - 6rem))" }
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
                        const original = messages.find(
                          (item) => item.id === message.replyToMessageId,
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
                        onCancel={() => {
                          setEditing(undefined);
                          composer.current?.focus({ preventScroll: true });
                        }}
                        onSaved={(updated) => {
                          setEditing(undefined);
                          updateMessage(
                            updated.chatId,
                            updated.id,
                            () => updated,
                          );
                          onSent();
                        }}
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
                    mediaOnly
                      ? "contents"
                      : "flex items-end justify-between gap-2"
                  }
                >
                  {!message.deleted &&
                    (editing?.id !== message.id ||
                      editing.chatId !== message.chatId) && (
                      <MessageActions
                        media={mediaOnly}
                        message={message}
                        onEdit={() => setEditing(message)}
                        onForward={() => onForward(message)}
                        allowedReactions={history?.allowedReactions}
                        onReply={() => {
                          setSendingVia(message.chatId);
                          setReplyTo(message);
                          composer.current?.focus();
                        }}
                        onRecalled={() =>
                          setRecalled((previous) =>
                            new Set(previous).add(
                              `${message.chatId}:${message.id}`,
                            ),
                          )
                        }
                        onReaction={(key, remove) => {
                          updateMessage(message.chatId, message.id, (item) => {
                            const reactions = (item.reactions ?? []).map(
                              (reaction) => ({ ...reaction }),
                            );
                            const existing = reactions.find(
                              (reaction) => reaction.key === key,
                            );
                            if (existing) {
                              existing.count += remove
                                ? -1
                                : existing.mine
                                  ? 0
                                  : 1;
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
        </LoadingContent>
      </div>
      <div className="relative shrink-0 border-t bg-background p-3">
        {later && (
          <MessageLaterDialog
            chatId={later.chatId}
            recipient={laterRecipient}
            initialText={later.message}
            defaultMinutes={later.minutes}
            command={later.command}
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
              if (!later.keepDraft)
                updateText(
                  message ? `${later.command} ${message}` : later.command,
                );
              setCommandsClosed(true);
              requestAnimationFrame(() => composer.current?.focus());
            }}
            onScheduled={(saved) => {
              if (later.ruleRunId)
                mutateCache(`${workflowsUrl}?view=drafts`).catch(() => {});
              if (!later.keepDraft) updateText("");
              setLater(null);
              saveScheduledRow(saved);
              requestAnimationFrame(() => composer.current?.focus());
            }}
          />
        )}
        {(addingContacts ||
          preparingInvite ||
          assistantRunning ||
          replyDraft?.pending) && (
          <div
            role="progressbar"
            aria-label={
              replyDraft?.pending
                ? "Drafting reply"
                : assistantRunning
                  ? "Running AI command"
                  : addingContacts
                    ? "Adding contacts"
                    : "Preparing invitation"
            }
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
            if (draft.target !== destination.id) setSendingVia(draft.target);
            if (draft.invite) {
              if (inviteDraft || emailRequestDraft)
                throw new Error("Finish the current invitation first.");
              if (draft.invite.kind === "email_request")
                setEmailRequestDraft(draft.invite.text);
              else {
                setInviteDraft(draft.invite.proposal);
                setReviewingInvite(false);
              }
              return;
            }
            if (draft.action === "messages.later") {
              setLater({
                chatId: draft.target,
                command: "/later",
                message: draft.text,
                minutes: draft.minutes ?? 60,
                keepDraft: true,
                ruleRunId: draft.id,
                scheduleId: draft.scheduleId,
              });
              return false;
            }
            const value = text ? `${text}\n${draft.text}` : draft.text;
            markLiteral(true);
            updateText(value);
            composer.current?.focus();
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
            composerDrag.current = { y: event.clientY, height: composerHeight };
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
        {inviteDraft && !reviewingInvite && (
          <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setReviewingInvite(true)}
            >
              Review invitation
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setInviteDraft(null)}
            >
              Dismiss
            </Button>
          </div>
        )}
        {replyDraft?.error && (
          <p role="alert" className="mb-2 text-xs text-destructive">
            {replyDraft.error}
          </p>
        )}
        {replyDraft?.suggestion && (
          <div className="mb-2 space-y-1 rounded-md border px-2 py-1.5 text-xs">
            <p className="max-h-24 overflow-y-auto whitespace-pre-wrap">
              {replyDraft.suggestion}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (!replyDraft.suggestion) return;
                  if (!replyDraft.error) markLiteral(true);
                  updateText(
                    text
                      ? `${text}\n${replyDraft.suggestion}`
                      : replyDraft.suggestion,
                  );
                  setReplyDraft({}, false);
                  composer.current?.focus();
                }}
              >
                {text ? "Append to draft" : "Use draft"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setReplyDraft({}, false)}
              >
                Dismiss
              </Button>
            </div>
          </div>
        )}
        {emailRequestDraft && (
          <div className="mb-2 text-xs text-muted-foreground">
            An email address is needed.{" "}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                markLiteral(true);
                updateText(emailRequestDraft);
                setEmailRequestDraft(null);
                composer.current?.focus();
              }}
            >
              Use email request draft
            </Button>
          </div>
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
        <div
          className="relative flex items-stretch gap-2"
          style={{ height: composerHeight }}
        >
          {!addingContacts &&
            !assistantRunning &&
            (assistantResult || contactResult) && (
              <p
                role="status"
                className="absolute bottom-full left-0 right-0 mb-1 rounded border bg-background p-2 text-xs text-muted-foreground"
              >
                {assistantResult || contactResult}
              </p>
            )}
          {commands.length > 0 && (
            <div
              id="message-command-menu"
              role="listbox"
              aria-label="Message commands"
              className="absolute bottom-full left-12 right-12 z-30 mb-2 overflow-hidden rounded-md border bg-popover p-1 shadow-lg"
            >
              {commands.map((item, index) => (
                <button
                  key={item.command}
                  id={`message-command-${index}`}
                  type="button"
                  role="option"
                  aria-selected={index === selectedCommand}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setCommandIndex(index)}
                  onClick={() => {
                    updateText(item.command);
                    setCommandsClosed(true);
                    composer.current?.focus();
                  }}
                  className={`flex w-full items-center gap-3 rounded px-3 py-2 text-left text-sm ${index === selectedCommand ? "bg-accent text-accent-foreground" : "text-muted-foreground"}`}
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
              className="h-full w-28 shrink-0 rounded-md border bg-background px-2 text-xs"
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
                    ? ` ? ${member.account}`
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
          <textarea
            data-slash-native
            ref={composer}
            aria-label="Reply to conversation"
            placeholder={
              destination.readOnly
                ? "Read-only conversation"
                : "Write a message… (/ for commands)"
            }
            value={later ? "" : text}
            aria-autocomplete="list"
            aria-controls={
              mentions.visible
                ? "message-mention-menu"
                : commands.length
                  ? "message-command-menu"
                  : undefined
            }
            aria-activedescendant={
              mentions.visible && mentions.candidates.length
                ? `message-mention-${mentions.selected}`
                : commands.length
                  ? `message-command-${selectedCommand}`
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
            onChange={(event) =>
              mentions.change(event.target.value, event.target.selectionStart)
            }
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
                  setCommandIndex(
                    (selectedCommand +
                      (event.key === "ArrowDown" ? 1 : commands.length - 1)) %
                      commands.length,
                  );
                  return;
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  setCommandsClosed(true);
                  return;
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  const command = commands[selectedCommand].command;
                  setCommandsClosed(true);
                  if (normalizeText(commandText) === normalizeText(command))
                    send();
                  else {
                    updateText(command);
                    setCommandsClosed(true);
                  }
                  return;
                }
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
            className="h-full min-h-0 min-w-0 flex-1 resize-none rounded-md border bg-background px-3 py-2 text-sm leading-5"
          />
          <Button
            size="icon"
            aria-label="Send message"
            className="h-full w-10 shrink-0"
            disabled={
              destination.readOnly || (!text.trim() && !attachments.length)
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

function conversationGradient(
  members: Conversation[],
  sendingNetwork: string,
): string {
  const selected = networkName(sendingNetwork);
  const networks = [
    ...new Set(members.map((member) => networkName(member.network))),
  ].filter((network) => network !== selected);
  networks.push(selected);
  const colors = networks.map((network) => networkColor(network, 18, 12));
  if (colors.length === 1) colors.push(colors[0]);
  return `linear-gradient(to bottom, ${colors.join(", ")})`;
}

function conversationTheme(network: string): CSSProperties {
  const h = hue(network);
  const saturation = networkName(network) === "SMS" ? 0 : 18;
  return {
    "--background": `${h} ${saturation}% 12%`,
    "--muted": `${h} ${saturation * 0.75}% 19%`,
    "--border": `${h} ${saturation * 0.75}% 24%`,
    "--input": `${h} ${saturation * 0.75}% 24%`,
    "--accent": `${h} ${saturation * 0.75}% 22%`,
  } as CSSProperties;
}
