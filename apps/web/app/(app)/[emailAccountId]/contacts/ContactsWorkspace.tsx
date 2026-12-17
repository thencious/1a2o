"use client";

import { indexContactDirectory } from "@/utils/contacts/directory-index";
import { uncachedJsonReader } from "@/utils/workspace/read-json";
import { useListSelection } from "@/hooks/useListSelection";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { ArrowLeft, ContactRound, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
} from "@/components/ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { combineContactsAction } from "@/utils/actions/combine-contacts";
import { LinkedInContactsConnection } from "@/components/LinkedInContactsConnection";
import { MailListToolbarSurface } from "@inboxzero/mail-ui/MailListToolbarSurface";
import {
  ResizablePanel,
  ResizablePanelGroup,
  ResizableHandle,
} from "@/components/ui/resizable";
import { FilterTabs } from "@/components/workspace/FilterTabs";
import { refreshBeeperContactsAction } from "@/utils/actions/beeper-contacts";
import { getActionErrorMessage } from "@/utils/error";
import { getAccountLinkingUrl } from "@/utils/account-linking";
import { redirectToSafeUrl } from "@/utils/redirect";
import { networkName, networkColor } from "@/utils/beeper/network";
import {
  mergeContacts,
  contactValues,
  contactNetworkKey,
} from "@/utils/contacts/merge";
import type { ContactsSnapshot } from "@/utils/beeper/contact-types";
import { UnifiedContactDetail } from "./ContactDetail";

const readContacts = uncachedJsonReader("Could not load contacts.");

export function ContactsWorkspace() {
  const { data, error, isLoading, mutate } = useSWR<ContactsSnapshot>(
    "/api/user/messages/contacts",
    readContacts<ContactsSnapshot>,
    { revalidateOnFocus: false, refreshInterval: 60_000 },
  );
  const [query, setQuery] = useState("");
  const [network, setNetwork] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const {
    selectedIds,
    selectRow,
    selectContextRow,
    clearSelection: clearSelectedRows,
  } = useListSelection();
  const [combining, setCombining] = useState(false);
  const [combineBusy, setCombineBusy] = useState(false);
  const [combineFailure, setCombineFailure] = useState("");
  const [limit, setLimit] = useState(200);
  const [refreshing, setRefreshing] = useState(false);
  const [failure, setFailure] = useState("");
  const autoRefreshed = useRef(false);
  const refresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    setFailure("");
    try {
      const result = await refreshBeeperContactsAction();
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      await mutate();
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : "Could not refresh contacts.",
      );
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, mutate]);
  useEffect(() => {
    if (!data || autoRefreshed.current) return;
    autoRefreshed.current = true;
    if (Date.now() - Date.parse(data.updatedAt) > 15 * 60_000) refresh();
  }, [data, refresh]);
  const accounts = data?.accounts ?? [];
  const rows = useMemo(() => mergeContacts(data?.accounts ?? []), [data]);
  const names = [
    ...new Set(accounts.map((account) => networkName(account.network))),
  ].sort();
  const directory = useMemo(() => indexContactDirectory(rows), [rows]);
  const matches = useMemo(
    () => directory.search(query, network),
    [directory, query, network],
  );
  const current = selected ? directory.bySource.get(selected) : undefined;
  const clearSelection = () => {
    setSelected(null);
    clearSelectedRows();
  };
  const linkedInDirectAccount = accounts.find(
    (account) =>
      account.source === "linkedin-session" ||
      account.source === "linkedin-portability",
  );
  const linkedInSyncAccount =
    linkedInDirectAccount ??
    accounts.find(
      (account) => contactNetworkKey(account.network) === "linkedin",
    );
  const shownAccounts = accounts.filter((account) => {
    if (network && networkName(account.network) !== network) return false;
    // Beeper can list the LinkedIn messaging connection without a contact book.
    return !(
      linkedInDirectAccount &&
      contactNetworkKey(account.network) === "linkedin" &&
      !account.source &&
      !account.contacts.length &&
      !account.error
    );
  });
  const counts = new Map([
    ["all", rows.length],
    ...names.map(
      (name) =>
        [name, directory.networkCounts.get(contactNetworkKey(name)) ?? 0] as [
          string,
          number,
        ],
    ),
  ]);
  const selectNetwork = (value: string) => {
    setNetwork(value === "all" ? null : value);
    setLimit(200);
  };
  const selectedPeople = rows.filter((person) => selectedIds.has(person.key));
  const combineSelected = async () => {
    if (combineBusy || selectedPeople.length < 2) return;
    setCombineBusy(true);
    setCombineFailure("");
    try {
      const result = await combineContactsAction({
        contactKeys: selectedPeople.map((person) => person.key),
      });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      await mutate();
      setSelected(JSON.stringify(["zenro:contacts", result.data.id]));
      clearSelectedRows();
      setCombining(false);
    } catch (error) {
      setCombineFailure(
        error instanceof Error ? error.message : "Could not combine contacts.",
      );
    } finally {
      setCombineBusy(false);
    }
  };
  return (
    <section
      aria-label="Unified contacts"
      data-rule-source="contacts"
      data-rule-item={JSON.stringify(
        current
          ? {
              title: current.name,
              sender: current.name,
              email: contactValues(current, "email")[0],
              text: [
                ...contactValues(current, "email"),
                ...contactValues(current, "phoneNumber"),
                ...contactValues(current, "company"),
              ]
                .join("\n")
                .slice(0, 16000),
            }
          : {},
      )}
      data-command-context={JSON.stringify({
        tab: "contacts",
        contactKey: current?.key ?? "",
        title: current?.name ?? "",
      })}
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <h1 className="sr-only">Contacts</h1>
      <Dialog
        open={combining}
        onOpenChange={(value) => {
          if (!combineBusy) setCombining(value);
        }}
      >
        <DialogContent>
          <DialogTitle>Combine contacts?</DialogTitle>
          <DialogDescription>
            Keep all unique details and profile links in one contact.
            Conversations stay separate.
          </DialogDescription>
          <ul className="space-y-1 text-sm">
            {selectedPeople.map((person) => (
              <li key={person.key}>{person.name}</li>
            ))}
          </ul>
          {combineFailure && (
            <p role="alert" className="text-sm text-destructive">
              {combineFailure}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={combineBusy}
              onClick={() => setCombining(false)}
            >
              Cancel
            </Button>
            <Button
              disabled={combineBusy || selectedPeople.length < 2}
              loading={combineBusy}
              onClick={combineSelected}
            >
              Combine contacts
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ResizablePanelGroup
        direction="horizontal"
        autoSaveId="messages-contacts-split"
        className="min-h-0 flex-1"
      >
        <ResizablePanel
          defaultSize={43}
          minSize={25}
          className={current ? "hidden min-w-0 md:block" : "min-w-0"}
        >
          <div className="flex h-full min-h-0 flex-col">
            <MailListToolbarSurface>
              <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-sidebar px-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
                <Search className="size-3.5 shrink-0" />
                <input
                  aria-label="Search contacts"
                  placeholder="Search all contacts"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setLimit(200);
                  }}
                  className="h-7 min-w-0 flex-1 border-0 bg-transparent px-0 py-0 text-sm outline-none focus:ring-0"
                />
              </div>
              <Button
                variant="outline"
                size="icon"
                className="size-8 shrink-0 rounded-lg"
                aria-label="Refresh contacts"
                title="Refresh contacts"
                disabled={refreshing || isLoading}
                onClick={refresh}
              >
                <RefreshCw
                  className={`size-3.5 ${refreshing || isLoading ? "animate-spin" : ""}`}
                />
              </Button>
            </MailListToolbarSurface>
            <div role="group" aria-label="Contact platforms">
              <FilterTabs
                splits={[
                  { name: "All", id: "all", deletable: false },
                  ...names.map((name) => ({
                    name,
                    id: name,
                    deletable: false,
                    style: {
                      backgroundColor: networkColor(name, 22, 22),
                      color: networkColor(name, 50, 78),
                    },
                  })),
                ]}
                activeSplitId={network ?? "all"}
                countsById={counts}
                selectedSplitIds={new Set([network ?? "all"])}
                onSelect={selectNetwork}
                onFocus={selectNetwork}
                onNewSplit={() => {}}
                canCreateSplits={false}
              />
            </div>
            <div
              className="flex items-center justify-between gap-3 border-b px-3 py-2 text-xs text-muted-foreground"
              role="status"
            >
              <span className="min-w-0 truncate">
                {isLoading
                  ? "Reading contacts from every account and page…"
                  : refreshing
                    ? "Refreshing…"
                    : ""}
              </span>
              {data && (
                <span className="ml-auto shrink-0 whitespace-nowrap">
                  Last refresh {new Date(data.updatedAt).toLocaleString()}
                </span>
              )}
            </div>
            {(error || failure) && (
              <p role="alert" className="border-b p-3 text-xs text-destructive">
                {failure || error.message}
                <Button
                  variant="ghost"
                  onClick={() => (data ? refresh() : mutate())}
                >
                  Retry
                </Button>
              </p>
            )}
            <div
              role="list"
              aria-label="Contacts"
              className="min-h-0 flex-1 overflow-auto"
            >
              {matches.slice(0, limit).map((person) => (
                <ContextMenu key={person.key}>
                  <ContextMenuTrigger asChild>
                    <div
                      role="listitem"
                      onContextMenu={() => selectContextRow(person.key)}
                    >
                      <button
                        type="button"
                        aria-label={`${person.name} on ${person.profiles.map((profile) => profile.network).join(", ")}`}
                        aria-pressed={selectedIds.has(person.key)}
                        aria-current={
                          current?.key === person.key ? "true" : undefined
                        }
                        onClick={(event) => {
                          selectRow(person.key, current?.key, event);
                          setSelected(person.profiles[0].sources[0].key);
                        }}
                        className={`flex w-full items-center gap-2 border-b border-l-2 px-3 py-2 text-left hover:bg-muted/50 ${selectedIds.has(person.key) || current?.key === person.key ? "bg-muted" : ""}`}
                        style={{
                          borderLeftColor: networkColor(
                            network ?? person.profiles[0].network,
                            50,
                            52,
                          ),
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm">{person.name}</div>
                          <div className="truncate text-xs text-muted-foreground">
                            {contactValues(person, "email")[0] ||
                              contactValues(person, "phoneNumber")[0] ||
                              contactValues(person, "username")[0] ||
                              person.profiles
                                .map((profile) => profile.network)
                                .join(" · ")}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap justify-end gap-1">
                          {person.profiles.map((profile) => (
                            <span
                              key={profile.key}
                              className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                              style={{
                                backgroundColor: networkColor(
                                  profile.network,
                                  22,
                                  22,
                                ),
                                color: networkColor(profile.network, 50, 78),
                              }}
                            >
                              {profile.network}
                            </span>
                          ))}
                        </div>
                      </button>
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem
                      disabled={
                        selectedPeople.length < 2 || selectedPeople.length > 20
                      }
                      onSelect={() => {
                        setCombineFailure("");
                        setCombining(true);
                      }}
                    >
                      Combine contacts
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              ))}
              {matches.length > limit && (
                <Button
                  variant="ghost"
                  className="w-full"
                  onClick={() => setLimit((value) => value + 200)}
                >
                  Show more contacts (
                  {(matches.length - limit).toLocaleString()} remaining)
                </Button>
              )}
              {!isLoading && !matches.length && (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  {query
                    ? "No contacts match this search."
                    : network
                      ? `Beeper returned no contacts for ${network}. This does not mean you have no connections there.`
                      : "Beeper has not provided any contacts yet."}
                </p>
              )}
            </div>
          </div>
        </ResizablePanel>
        <ResizableHandle
          aria-label="Resize contacts columns"
          className="hidden w-1.5 cursor-col-resize bg-border/40 hover:bg-muted-foreground/40 dark:bg-border/40 md:flex"
        />
        <ResizablePanel
          defaultSize={57}
          minSize={30}
          className={current ? "min-w-0" : "hidden min-w-0 md:block"}
        >
          <div className="h-full overflow-auto p-5 text-sm">
            {current ? (
              <>
                <Button
                  variant="ghost"
                  className="mb-3 md:hidden"
                  onClick={clearSelection}
                >
                  <ArrowLeft className="mr-2 size-4" />
                  Contacts
                </Button>
                <UnifiedContactDetail
                  person={current}
                  onClose={clearSelection}
                />
              </>
            ) : (
              <div className="mb-5 flex items-center gap-2 text-muted-foreground">
                <ContactRound className="size-5" />
                Select a contact to view their details.
              </div>
            )}
            {!current && (
              <div className="mt-6 border-t pt-4">
                <h2 className="mb-2 font-medium">Contacts by account</h2>
                <p className="mb-3 text-xs text-muted-foreground">
                  Email address books, Beeper contacts and LinkedIn connections.
                  Duplicate matching runs automatically whenever contacts
                  change.
                </p>
                {shownAccounts.map((account) => (
                  <div key={account.id} className="border-b py-3 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span
                        className="min-w-0 flex-1"
                        style={{ color: networkColor(account.network, 50, 78) }}
                      >
                        {networkName(account.network)} · {account.name}
                      </span>
                      {account.id === linkedInSyncAccount?.id && (
                        <LinkedInContactsConnection onChange={() => mutate()} />
                      )}
                      <strong className="shrink-0 whitespace-nowrap text-right tabular-nums">
                        {account.contacts.length.toLocaleString()}
                      </strong>
                    </div>
                    <p className="mt-1 text-muted-foreground">
                      {account.error
                        ? account.error
                        : `All ${account.pages} API page${account.pages === 1 ? "" : "s"} read${account.contacts.length ? "" : "; no contacts returned"}.`}
                    </p>
                    {account.source === "email-contacts" &&
                      account.reconnectRequired && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="mt-2"
                          onClick={async () => {
                            if (
                              !account.emailProvider ||
                              !account.emailAccountId
                            )
                              return;
                            try {
                              const url = await getAccountLinkingUrl(
                                account.emailProvider,
                                {
                                  reconnectEmailAccountId:
                                    account.emailAccountId,
                                },
                              );
                              redirectToSafeUrl(url, { allowExternal: true });
                            } catch (error) {
                              setFailure(
                                error instanceof Error
                                  ? error.message
                                  : "Could not request contacts access.",
                              );
                            }
                          }}
                        >
                          Enable contacts
                        </Button>
                      )}
                    {account.apiDisabled && (
                      <a
                        className="mt-2 block underline"
                        href="https://console.cloud.google.com/apis/library/people.googleapis.com"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Enable Google People API
                      </a>
                    )}
                    {account.error && account.fetchedAt && (
                      <p className="mt-1 text-muted-foreground">
                        Saved results from{" "}
                        {new Date(account.fetchedAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </section>
  );
}
