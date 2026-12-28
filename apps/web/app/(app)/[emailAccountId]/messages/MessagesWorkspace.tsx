"use client";

import { ScrollPreload } from "@inboxzero/mail-ui/ScrollPreload";
import {
  AlertRetry,
  WorkspaceAlert,
} from "@/components/workspace/WorkspaceAlerts";

import {
  indexConversations,
  conversationCategories,
  conversationCounts,
} from "@/utils/messages/conversation-list";
import { useListSelection } from "@/hooks/useListSelection";
import { combineConversationsAction } from "@/utils/actions/combine-conversations";

import {
  CombineDialog,
  CombineMenu,
  CombineToolbar,
} from "@/components/workspace/CombineMenu";
import { FilterTabs } from "@/components/workspace/FilterTabs";
import { useTagBar } from "@/components/workspace/useTagBar";
import {
  conversationRowProps,
  ConversationSummary,
} from "./ConversationSummary";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { useRouter, useSearchParams } from "next/navigation";
import { networkName, networkBadge } from "@/utils/beeper/network";
import { useConversationInbox } from "@/hooks/useConversationInbox";
import { Mail, MessageSquare, Search, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MailListToolbarSurface } from "@inboxzero/mail-ui/MailListToolbarSurface";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import { LoadingContent } from "@/components/LoadingContent";
import { getActionErrorMessage } from "@/utils/error";
import { ActiveConversation } from "./ActiveConversation";
import { readMessages, useMessagingStatus } from "@/hooks/useMessagingStatus";
import { useVisiblePresence } from "./ConversationPresence";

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
  const inbox = useConversationInbox(!!status?.running);
  const {
    active: selected,
    setSelected,
    all,
    open,
    refreshGroups,
    forwarding,
    data,
    error,
    isLoading,
    mutate,
    preload,
  } = inbox;
  const selection = useListSelection();
  const {
    selectedIds,
    rowProps,
    clearSelection: clearSelectedRows,
  } = selection;
  const [combining, setCombining] = useState(false);
  const [combineBusy, setCombineBusy] = useState(false);
  const [combineFailure, setCombineFailure] = useState("");
  const [query, setQuery] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [selectedTag, setTag] = useState<string | null>(null);
  const [network, setNetwork] = useState<string | null>(null);
  const tags = useTagBar(Boolean(network || selectedTag));
  const { data: rulesStatus } = useSWR<{
    enabled: boolean;
    working: boolean;
    lastError?: string;
    rules: { label: string; enabled: boolean; action?: string }[];
  }>("/api/user/automation?domain=messages", readMessages, {
    refreshInterval: 5000,
  });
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
  }, [all, notificationChatId, notificationKey, setSelected]);
  const tagNames = useMemo(
    () => conversationCategories(index, rulesStatus?.rules),
    [index, rulesStatus?.rules],
  );
  const tag =
    selectedTag && tagNames.includes(selectedTag) ? selectedTag : null;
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
    style: networkBadge(name, network === name),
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
      ({ item, labels, networks, searchText }) =>
        (!unreadOnly || item.unread > 0) &&
        (!tag || labels.includes(tag)) &&
        (!network || networks.has(network)) &&
        searchText.includes(text),
    );
  }, [index, network, query, tag, unreadOnly]);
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
  const list = useRef<HTMLDivElement>(null);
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
    if (visible[next]) {
      list.current
        ?.querySelectorAll('[role="listitem"]')
        [next]?.scrollIntoView({ block: "nearest" });
      open(visible[next].item);
    }
  };
  const { observe, statuses } = useVisiblePresence(selected);
  const combine = {
    label: "Combine conversations",
    disabled: selectedIds.size < 2,
    onCombine: () => {
      setCombineFailure("");
      setCombining(true);
    },
  };

  return (
    <section
      aria-label="Unified messages"
      onKeyDown={keyboard}
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <CombineDialog
        open={combining}
        onOpenChange={setCombining}
        busy={combineBusy}
        error={combineFailure}
        title="Combine contacts too?"
        description="Combine the selected conversations into one history. Combining contacts also keeps all their unique details and profile links, using the most complete name."
        actions={
          <>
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
          </>
        }
      />

      <h1 className="sr-only">Messages</h1>
      {status && statusError && (
        <WorkspaceAlert
          id="messages-status"
          title="Could not check messaging connections"
          description={statusError.message}
          variant="warning"
          action={<AlertRetry onClick={() => refreshStatus()} />}
        />
      )}
      {data && error && (
        <WorkspaceAlert
          id="messages-refresh"
          title="Could not refresh conversations"
          description={error.message}
          variant="warning"
          action={<AlertRetry onClick={() => mutate()} />}
        />
      )}
      {rulesStatus?.lastError && (
        <WorkspaceAlert
          id={`message-rules:${rulesStatus.lastError}`}
          title="Message tagging failed"
          description={rulesStatus.lastError}
          variant="warning"
        />
      )}
      {!data && !status && statusError ? (
        <div role="alert" className="p-6 text-sm text-destructive">
          {statusError.message}
          <Button variant="ghost" onClick={() => refreshStatus()}>
            Retry
          </Button>
        </div>
      ) : status && !status.running && (!status.configured || !data?.length) ? (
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
                <CombineToolbar selection={selection} {...combine}>
                  <div className="ui-search px-2.5">
                    <Search className="size-3.5 shrink-0" />
                    <input
                      aria-label="Search conversations"
                      placeholder="Search messages"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      className="h-7 min-w-0 flex-1 border-0 bg-transparent px-0 py-0 text-sm outline-none focus:ring-0"
                    />
                  </div>
                  {tags.control}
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
                </CombineToolbar>
              </MailListToolbarSurface>
              <div
                hidden={!tags.visible}
                role="group"
                aria-label="Conversation tags"
              >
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
                      rulesStatus?.working && (
                        <span
                          className="text-xs text-muted-foreground"
                          role="status"
                        >
                          Tagging…
                        </span>
                      )
                    }
                  />
                </div>
              </div>
              <div
                className="min-h-0 flex-1 overflow-y-auto"
                role="list"
                ref={list}
                aria-label="Conversations"
                data-highlight-items={
                  selection.selecting || selectedIds.size > 1
                    ? visible
                        .filter(({ item }) => selectedIds.has(item.id))
                        .map(({ item }) =>
                          [item.title, item.preview].filter(Boolean).join("\n"),
                        )
                        .join("\n\n")
                    : ""
                }
              >
                <LoadingContent
                  loading={!data && (!status || isLoading)}
                  error={error && !data ? { error: error.message } : undefined}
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
                  {!visible.length && !preload.next && (
                    <p className="p-6 text-center text-sm text-muted-foreground">
                      {query || unreadOnly || tag || network
                        ? "No matching conversations."
                        : "No conversations yet. Add an account in Messages settings."}
                    </p>
                  )}
                  <CombineMenu {...combine}>
                    {visible.map(({ item, networks }) => {
                      const row = conversationRowProps(item, networks, observe);
                      return (
                        <div
                          role="listitem"
                          key={item.id + (row["data-presence-rooms"] ?? "")}
                        >
                          <button
                            type="button"
                            {...rowProps(item.id, selected?.id, () =>
                              open(item),
                            )}
                            aria-label={`${item.title}: ${item.preview}`}
                            {...row}
                          >
                            <ConversationSummary
                              item={item}
                              networks={networks}
                              statuses={statuses}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </CombineMenu>
                </LoadingContent>
                <ScrollPreload
                  {...preload}
                  busy={preload.busy || !!forwarding}
                />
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
            {selected ? (
              <ActiveConversation inbox={inbox} statuses={statuses} />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Select a conversation to read it here.
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      )}
    </section>
  );
}
