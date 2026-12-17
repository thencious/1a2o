"use client";

import {
  indexConversations,
  conversationCounts,
} from "@/utils/messages/conversation-list";
import { useListSelection } from "@/hooks/useListSelection";
import { combineConversationsAction } from "@/utils/actions/combine-conversations";
import {
  groupConversations,
  type ConversationGroup,
} from "@/utils/messages/conversation-groups";
import { CombineMenu } from "@/components/workspace/CombineMenu";
import { FilterTabs } from "@/components/workspace/FilterTabs";
import { ConversationSummary } from "./ConversationSummary";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { useRouter, useSearchParams } from "next/navigation";
import { networkName, networkColor } from "@/utils/beeper/network";
import useSWRInfinite from "swr/infinite";
import { Mail, MessageSquare, Search, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MailListToolbarSurface } from "@inboxzero/mail-ui/MailListToolbarSurface";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import { LoadingContent } from "@/components/LoadingContent";
import { readBeeperChatAction } from "@/utils/actions/beeper";
import { getActionErrorMessage } from "@/utils/error";
import { useRuleDrafts } from "@/hooks/useWorkflows";
import { useMessageDrafts } from "@/hooks/useMessageDrafts";
import { conversationsWithDrafts } from "@/utils/beeper/message-drafts";
import { uniqueConversations } from "@/utils/beeper/conversations";
import type {
  ChatMessage,
  Conversation,
  ConversationPage,
} from "@/utils/beeper/types";
import { ForwardMessageDialog } from "./ForwardMessageDialog";
import { conversationHistoryScope } from "@/utils/messages/conversation-groups";
import {
  readMessages,
  useMessagingStatus,
  conversationListUrl,
} from "@/hooks/useMessagingStatus";
import { ConversationThread } from "./ConversationThread";
import { useVisiblePresence } from "./ConversationPresence";
import { presenceRooms } from "@/utils/messages/presence";

export function MessagesWorkspace() {
  const { mutate: mutateCache } = useSWRConfig();
  const searchParams = useSearchParams();
  const notificationChatId = searchParams.get("chatId");
  const notificationKey = `${notificationChatId ?? ""}:${searchParams.get("notification") ?? ""}`;
  const source = searchParams.get("connection");
  const router = useRouter();
  const networkTarget = searchParams.get("network");
  useEffect(() => {
    if (source !== "beeper" && source !== "direct") return;
    const query = new URLSearchParams({
      section: "messages",
      connection: source,
    });
    if (networkTarget) query.set("network", networkTarget);
    router.replace(`/settings?${query}`, { scroll: false });
  }, [networkTarget, router, source]);
  const openedNotification = useRef("");
  const {
    data: status,
    error: statusError,
    mutate: refreshStatus,
  } = useMessagingStatus();
  const [selected, setSelected] = useState<Conversation | null>(null);
  const { data: conversationGroups, mutate: refreshGroups } = useSWR<
    ConversationGroup[]
  >("/api/user/messages/groups", readMessages);
  const {
    selectedIds,
    rowProps,
    clearSelection: clearSelectedRows,
  } = useListSelection();
  const [combining, setCombining] = useState(false);
  const [combineBusy, setCombineBusy] = useState(false);
  const [combineFailure, setCombineFailure] = useState("");
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [query, setQuery] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [network, setNetwork] = useState<string | null>(null);
  const { data: rulesStatus } = useSWR<{
    enabled: boolean;
    working: boolean;
    lastError?: string;
    rules: { label: string; enabled: boolean; action?: string }[];
  }>("/api/user/automation?domain=messages", readMessages, {
    refreshInterval: 5000,
  });
  const { data, error, size, setSize, isLoading, isValidating, mutate } =
    useSWRInfinite<ConversationPage>(
      (index, previous) =>
        !status?.running || (previous && !previous.hasMore)
          ? null
          : `${conversationListUrl}${index ? `?cursor=${encodeURIComponent(previous!.cursor!)}` : ""}`,
      readMessages,
      {
        refreshInterval: 5000,
        refreshWhenHidden: true,
        revalidateFirstPage: true,
        revalidateOnFocus: true,
      },
    );
  const drafts = useMessageDrafts();
  const { data: suggestions } = useRuleDrafts();
  const grouped = useMemo(
    () =>
      groupConversations(
        uniqueConversations((data ?? []).map((page) => page.items)),
        conversationGroups ?? [],
      ),
    [data, conversationGroups],
  );
  const all = useMemo(
    () => conversationsWithDrafts(grouped, drafts, suggestions),
    [grouped, drafts, suggestions],
  );
  const index = useMemo(() => indexConversations(all), [all]);
  useEffect(() => {
    if (!notificationChatId || openedNotification.current === notificationKey)
      return;
    const conversation = all.find(
      (item) =>
        item.id === notificationChatId ||
        item.members?.some((member) => member.id === notificationChatId),
    );
    if (!conversation) return;
    openedNotification.current = notificationKey;
    setSelected(conversation);
  }, [all, notificationChatId, notificationKey]);
  const tagNames = [
    ...new Set([
      "Business",
      "Casual",
      "Notification",
      "Other",
      ...(rulesStatus?.rules
        .filter(
          (rule) => rule.enabled && rule.action !== "actions" && rule.label,
        )
        .map((rule) => rule.label) ?? []),
      ...all.map((item) => item.ruleLabel ?? "").filter(Boolean),
    ]),
  ];
  const networkNames = [
    ...new Set([
      ...(status?.accounts.map((item) => networkName(item.network)) ?? []),
      ...index.flatMap(({ networks }) => [...networks]),
      "SMS",
    ]),
  ];
  const tagSplits = [
    { id: "all", name: "All", deletable: false },
    ...tagNames.map((name) => ({ id: `tag:${name}`, name, deletable: false })),
  ];
  const networkSplits = networkNames.map((name) => ({
    id: `app:${name}`,
    name,
    deletable: false,
    style: {
      backgroundColor: networkColor(name, 22, 22),
      color: networkColor(name, 50, 78),
      boxShadow:
        network === name
          ? `inset 0 0 0 1px ${networkColor(name, 50, 55)}`
          : undefined,
    },
  }));
  const tagCounts = useMemo(
    () => conversationCounts(index, network, tag),
    [index, network, tag],
  );
  const selectedTagIds = new Set([
    ...(tag ? [`tag:${tag}`] : []),
    ...(network ? [`app:${network}`] : []),
    ...(!tag && !network ? ["all"] : []),
  ]);
  const selectedTagId = tag ? `tag:${tag}` : network ? `app:${network}` : "all";
  const selectTag = (id: string, focus = false) => {
    if (id === "all") {
      setTag(null);
      setNetwork(null);
    } else if (id.startsWith("app:")) {
      setNetwork((current) =>
        !focus && current === id.slice(4) ? null : id.slice(4),
      );
      if (focus) setTag(null);
    } else {
      setTag((current) =>
        !focus && current === id.slice(4) ? null : id.slice(4),
      );
      if (focus) setNetwork(null);
    }
  };
  const visible = useMemo(() => {
    const text = query.toLowerCase();
    return index.filter(
      ({ item, networks, searchText }) =>
        (!unreadOnly || item.unread > 0) &&
        (!tag || item.ruleLabel === tag) &&
        (!network || networks.has(network)) &&
        searchText.includes(text),
    );
  }, [index, network, query, tag, unreadOnly]);
  useEffect(() => {
    if (
      data?.at(-1)?.hasMore &&
      !data.at(-1)?.items.length &&
      !isValidating &&
      size < 50
    )
      setSize(size + 1);
  }, [data, isValidating, size, setSize]);
  const combineSelected = async (combineContacts: boolean) => {
    setCombineBusy(true);
    setCombineFailure("");
    try {
      const result = await combineConversationsAction({
        chatIds: [...selectedIds],
        combineContacts,
      });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      await refreshGroups();
      await mutate();
      await mutateCache("/api/user/messages/contacts");
      clearSelectedRows();
      setSelected(result.data.members[0]);
      setCombining(false);
    } catch (error) {
      setCombineFailure(
        error instanceof Error
          ? error.message
          : "Could not combine conversations.",
      );
    } finally {
      setCombineBusy(false);
    }
  };
  const open = (item: Conversation) => {
    setSelected(item);
    Promise.all(
      (item.members ?? [item]).map((member) =>
        readBeeperChatAction({ chatId: member.id }),
      ),
    )
      .then((result) => {
        if (result.some((item) => item?.data)) mutate();
      })
      .catch(() => {});
  };
  const keyboard = (event: React.KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      !["ArrowDown", "ArrowUp"].includes(event.key) ||
      (event.target instanceof HTMLElement &&
        event.target.closest(
          'input,textarea,select,[contenteditable=true],[role="menu"],[role="menuitem"]',
        ))
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const index = visible.findIndex(({ item }) => item.id === selected?.id);
    const next =
      index < 0
        ? 0
        : Math.max(
            0,
            Math.min(
              visible.length - 1,
              index + (event.key === "ArrowDown" ? 1 : -1),
            ),
          );
    if (visible[next]) open(visible[next].item);
  };
  const activeConversation =
    selected && (all.find((item) => item.id === selected.id) ?? selected);
  const { observe, statuses } = useVisiblePresence(activeConversation);
  return (
    <section
      aria-label="Unified messages"
      onKeyDown={keyboard}
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <Dialog
        open={combining}
        onOpenChange={(value) => {
          if (!combineBusy) setCombining(value);
        }}
      >
        <DialogContent>
          <DialogTitle>Combine contacts too?</DialogTitle>
          <DialogDescription>
            Combine the selected conversations into one history. Combining
            contacts also keeps all their unique details and profile links,
            using the most complete name.
          </DialogDescription>
          {combineFailure && (
            <p role="alert" className="text-sm text-destructive">
              {combineFailure}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={combineBusy}
              onClick={() => setCombining(false)}
            >
              Cancel
            </Button>
            <Button
              variant="outline"
              disabled={combineBusy}
              onClick={() => combineSelected(false)}
            >
              No, conversations only
            </Button>
            <Button
              disabled={combineBusy}
              onClick={() => combineSelected(true)}
            >
              Yes, combine contacts too
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <h1 className="sr-only">Messages</h1>
      {statusError ? (
        <div role="alert" className="p-6 text-sm text-destructive">
          {statusError.message}
          <Button variant="ghost" onClick={() => refreshStatus()}>
            Retry
          </Button>
        </div>
      ) : status && !status.running ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
          <MessageSquare className="size-8" />
          <p>
            {status.error ||
              "Connect your messaging apps directly or through Beeper to see your conversations here."}
          </p>
          <Button
            variant="outline"
            onClick={() => router.push("/settings?section=messages")}
          >
            {status.configured ? "Check connection" : "Connect accounts"}
          </Button>
        </div>
      ) : (
        <ResizablePanelGroup
          direction="horizontal"
          autoSaveId="unified-messages-split"
          className="min-h-0 flex-1"
        >
          <ResizablePanel
            defaultSize={43}
            minSize={25}
            className={selected ? "hidden min-w-0 md:block" : "min-w-0"}
          >
            <div className="flex h-full min-h-0 flex-col">
              <MailListToolbarSurface>
                <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-sidebar px-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
                  <Search className="size-3.5 shrink-0" />
                  <input
                    aria-label="Search conversations"
                    placeholder="Search messages"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    className="h-7 min-w-0 flex-1 border-0 bg-transparent px-0 py-0 text-sm outline-none focus:ring-0"
                  />
                </div>
                <Button
                  variant="outline"
                  size="icon"
                  className={`size-8 shrink-0 rounded-lg ${unreadOnly ? "bg-accent text-foreground" : ""}`}
                  aria-label="Unread conversations"
                  aria-pressed={unreadOnly}
                  title="Unread conversations"
                  onClick={() => setUnreadOnly((value) => !value)}
                >
                  <Mail className="size-3.5" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="size-8 shrink-0 rounded-lg"
                  aria-label="Messages settings"
                  title="Messages settings"
                  onClick={() => router.push("/settings?section=messages")}
                >
                  <Settings className="size-3.5" />
                </Button>
              </MailListToolbarSurface>
              <div role="group" aria-label="Conversation tags">
                <div role="group" aria-label="Messaging apps">
                  <FilterTabs
                    splits={networkSplits}
                    activeSplitId={network ? `app:${network}` : null}
                    countsById={tagCounts}
                    selectedSplitIds={selectedTagIds}
                    onSelect={(id) => selectTag(id)}
                    onFocus={(id) => selectTag(id, true)}
                    canCreateSplits={false}
                    onNewSplit={() => {}}
                    className="border-b-0 pb-1"
                  />
                </div>
                <div role="group" aria-label="Message categories">
                  <FilterTabs
                    splits={tagSplits}
                    activeSplitId={selectedTagId}
                    countsById={tagCounts}
                    selectedSplitIds={selectedTagIds}
                    onSelect={(id) => selectTag(id)}
                    onFocus={(id) => selectTag(id, true)}
                    canCreateSplits={false}
                    onNewSplit={() => {}}
                    trailing={
                      <>
                        {rulesStatus?.working && (
                          <span
                            className="text-xs text-muted-foreground"
                            role="status"
                          >
                            Tagging...
                          </span>
                        )}
                        {rulesStatus?.lastError && (
                          <span
                            className="w-full text-xs text-muted-foreground"
                            role="status"
                          >
                            {rulesStatus.lastError}
                          </span>
                        )}
                      </>
                    }
                  />
                </div>
              </div>
              <div
                className="min-h-0 flex-1 overflow-y-auto"
                role="list"
                aria-label="Conversations"
              >
                <LoadingContent
                  loading={!status || isLoading}
                  error={error ? { error: error.message } : undefined}
                >
                  {network === "SMS" &&
                    status?.running &&
                    !status.accounts.some(
                      (account) => networkName(account.network) === "SMS",
                    ) && (
                      <div className="flex items-center justify-center gap-2 px-3 py-2 text-sm text-muted-foreground">
                        Google Messages is not connected.
                        <Button
                          variant="link"
                          size="sm"
                          onClick={() =>
                            router.push(
                              "/settings?section=messages&connection=direct&network=gmessages",
                            )
                          }
                        >
                          Connect SMS
                        </Button>
                      </div>
                    )}
                  {!visible.length && (
                    <p className="p-6 text-center text-sm text-muted-foreground">
                      {query || unreadOnly || tag || network
                        ? "No matching conversations."
                        : "No conversations yet. Add an account in Messages settings."}
                    </p>
                  )}
                  <CombineMenu
                    label="Combine conversations"
                    disabled={selectedIds.size < 2}
                    onCombine={() => {
                      setCombineFailure("");
                      setCombining(true);
                    }}
                  >
                    {visible.map(({ item, networks }) => {
                      const rooms = presenceRooms(item);
                      const roomIds = rooms.length
                        ? JSON.stringify(rooms.map((room) => room.id))
                        : undefined;
                      return (
                        <div role="listitem" key={item.id + (roomIds ?? "")}>
                          <button
                            type="button"
                            {...rowProps(item.id, selected?.id, () =>
                              open(item),
                            )}
                            aria-label={`${item.title}: ${item.preview}`}
                            ref={roomIds ? observe : undefined}
                            data-presence-rooms={roomIds}
                            className="relative block w-full border-b border-l-[3px] px-3 py-2 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-muted/60 aria-[current=true]:bg-muted/60"
                            style={
                              item.members
                                ? {
                                    borderLeftWidth: 0,
                                    paddingLeft: 12 + 3 * networks.size,
                                  }
                                : {
                                    borderLeftColor: networkColor(
                                      item.network,
                                      50,
                                      52,
                                    ),
                                  }
                            }
                          >
                            {item.members && (
                              <span
                                aria-hidden="true"
                                className="absolute inset-y-0 left-0 flex"
                              >
                                {[...networks].map((name) => (
                                  <span
                                    key={name}
                                    style={{
                                      width: 3,
                                      background: networkColor(name, 50, 52),
                                    }}
                                  />
                                ))}
                              </span>
                            )}
                            <ConversationSummary
                              item={item}
                              statuses={statuses}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </CombineMenu>
                </LoadingContent>
                {data?.at(-1)?.hasMore && (
                  <Button
                    variant="ghost"
                    className="w-full"
                    disabled={isValidating}
                    onClick={() => setSize(size + 1)}
                  >
                    Load more conversations
                  </Button>
                )}
              </div>
            </div>
          </ResizablePanel>
          <ResizableHandle
            aria-label="Resize messages columns"
            className="hidden w-1.5 cursor-col-resize bg-border/40 hover:bg-muted-foreground/40 dark:bg-border/40 dark:hover:bg-muted-foreground/40 md:flex"
          />
          <ResizablePanel
            defaultSize={57}
            minSize={30}
            className={selected ? "min-w-0" : "hidden min-w-0 md:block"}
          >
            {activeConversation ? (
              <ConversationThread
                key={conversationHistoryScope(activeConversation)}
                conversation={activeConversation}
                statuses={statuses}
                onBack={() => setSelected(null)}
                onSent={() => mutate()}
                onForward={setForwarding}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Select a conversation to read it here.
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      )}

      {forwarding && (
        <ForwardMessageDialog
          message={forwarding}
          conversations={all}
          hasMore={Boolean(data?.at(-1)?.hasMore)}
          loadingMore={isValidating}
          onLoadMore={() => {
            setSize(size + 1);
          }}
          onClose={() => setForwarding(null)}
          onSubmitted={() => {
            mutate();
          }}
          onForwarded={(conversation) => {
            setForwarding(null);
            setSelected(conversation);
          }}
        />
      )}
    </section>
  );
}
