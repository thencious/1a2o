import { ScrollPreload } from "@inboxzero/mail-ui/ScrollPreload";
import { format, isSameDay, isValid } from "date-fns";
import { ArrowLeft, SquarePen, Search } from "lucide-react";
import Link from "next/link";
import {
  Activity,
  lazy,
  Suspense,
  useMemo,
  useDeferredValue,
  type ReactNode,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import {
  getEmailThreadLabels,
  type EmailMessageCellLabel,
} from "@/components/EmailMessageCellLabels";
import { LabelChip } from "@/components/workspace/LabelChip";
import { useLabelsByAccount } from "../mail/use-combined-mail-threads";
import { combinedMailAccounts, useAccounts } from "@/hooks/useAccounts";
import { useConversationInbox } from "@/hooks/useConversationInbox";
import {
  conversationNetworks,
  indexConversations,
} from "@/utils/messages/conversation-list";
import {
  ConversationSummary,
  conversationRowProps,
} from "../messages/ConversationSummary";
import { useMessagingStatus } from "@/hooks/useMessagingStatus";
import {
  ConversationPresence,
  useVisiblePresence,
} from "../messages/ConversationPresence";
import { useSidebarAccount } from "@/hooks/useSidebarAccount";
import {
  useAccount,
  EmailAccountScopeProvider,
} from "@/providers/EmailAccountProvider";
import { useComposeModal } from "@/providers/ComposeModalProvider";
import type { OpenMail } from "./HomeMailReader";
import { useThreadRowTheme } from "../mail/use-thread-row-theme";
import { useMailAccountTheme } from "@/providers/MailAccountThemeProvider";
import { isThreadStarred } from "../mail/star-state";
import { networkName } from "@/utils/beeper/network";
import { cn } from "@/utils";
import { internalDateToDate } from "@/utils/date";
import { getConversationSubject } from "@/utils/email/subject";
import { decodeSnippet } from "@/utils/gmail/decode";
import { useMailEngineDemand } from "@/utils/mail-engine/MailEngineHost";
import { isThreadUnread } from "../mail/read-state";
import { getThreadParticipantNames } from "../mail/thread-participants";
import { getListThreadKey } from "../mail/types";
import { useEngineMailThreads } from "../mail/use-engine-mail-threads";
import {
  DetailHeader,
  Empty,
  SectionHeader,
  useHomeDestination,
  useHomeVisit,
  WorkspaceLink,
} from "./HomeSection";
import { panelNames } from "./home-layout";
import styles from "./home.module.css";

type MailPreview = {
  id: string;
  href: string;
  name: string;
  source: string;
  text: string;
  date: Date;
  unread: boolean;
  accountId?: string;
  labels: EmailMessageCellLabel[];
  starred: boolean;
  open: () => void;
};

const inbox = { type: "inbox" } as const;

export function RecentMail({ now }: { now: Date }) {
  const base = useHomeDestination("mail");
  return <HomeInbox key={base} base={base} now={now} />;
}

const HomeMailReader = lazy(() => import("./HomeMailReader"));

function HomeInbox({ base, now }: { base: string; now: Date }) {
  useMailEngineDemand();
  const { emailAccountId, isAllAccounts } = useSidebarAccount();
  const { userEmail, emailAccount } = useAccount();
  const { onOpen: compose } = useComposeModal();
  const [active, select] = useState<OpenMail | null>(null);
  const theme = useMailAccountTheme(
    active?.accountId ?? (isAllAccounts ? null : emailAccountId),
  );
  const [query, setQuery] = useState<string | null>(null);
  const term = useDeferredValue(query?.trim());
  const search = useMemo(() => (term ? { ...inbox, q: term } : inbox), [term]);
  const { data, error } = useAccounts();
  const scope = useMemo(() => {
    if (!isAllAccounts) return { accountIds: [emailAccountId] };
    const accounts = combinedMailAccounts(data?.emailAccounts);
    return {
      accountIds: accounts.map((account) => account.id),
      accounts: Object.fromEntries(
        accounts.map((account) => [account.id, account]),
      ),
    };
  }, [data?.emailAccounts, emailAccountId, isAllAccounts]);
  const labelsByAccount = useLabelsByAccount(scope.accountIds);
  const mail = useEngineMailThreads({
    emailAccountId,
    ...scope,
    query: search,
    enabled: scope.accountIds.length > 0,
  });
  const rows = useMemo(
    () =>
      mail.threads.flatMap((thread): MailPreview[] => {
        const latest = thread.messages.at(-1);
        if (!latest) return [];
        const account = "account" in thread ? thread.account : undefined;
        const address = account?.email ?? userEmail;
        const params = new URLSearchParams({
          split: "all",
          "thread-id": thread.id,
        });
        if (account) params.set("thread-account-id", account.id);
        const href = `${base}&${params}`;
        const accountId = account?.id ?? emailAccountId;
        const subject =
          getConversationSubject(thread.messages) || "(No subject)";
        return [
          {
            id: getListThreadKey(thread),
            href,
            open: () => select({ accountId, thread, href, subject }),
            name:
              getThreadParticipantNames(
                [...(thread.participantMessages ?? []), ...thread.messages],
                address,
              ).join(", ") || latest.headers.from,
            source: address,
            accountId: account?.id,
            labels: getEmailThreadLabels({
              messages: thread.messages,
              userLabels: labelsByAccount[accountId] ?? {},
            }),
            starred: isThreadStarred(thread.messages),
            date: internalDateToDate(latest.internalDate),
            text:
              getConversationSubject(thread.messages) ||
              decodeSnippet(thread.snippet ?? "") ||
              "(No subject)",
            unread: isThreadUnread(thread.messages),
          },
        ];
      }),
    [mail.threads, base, userEmail, emailAccountId, labelsByAccount],
  );
  const reader =
    active &&
    (emailAccount?.id === active.accountId
      ? emailAccount
      : data?.emailAccounts.find((account) => account.id === active.accountId));
  const close = () =>
    select((current) => (current === active ? null : current));
  return (
    <div
      className="mail-account-theme flex min-h-0 flex-1 flex-col bg-background text-foreground"
      style={theme}
    >
      <Activity mode={active ? "hidden" : "visible"}>
        <RecentList
          tab="mail"
          rows={rows}
          onOpen={(row) => row.open()}
          renderRow={(row) => <MailRow key={row.id} item={row} now={now} />}
          loading={mail.isLoading || (!data && !error && isAllAccounts)}
          unavailable={
            !!mail.error || !!error || (!!data && !scope.accountIds.length)
          }
          actions={
            <button
              type="button"
              title="Compose email"
              aria-label="Compose email"
              onClick={compose}
              className={styles.iconButton}
            >
              <SquarePen size={14} />
            </button>
          }
          search={{
            query,
            change: setQuery,
            more: {
              next: mail.nextPage,
              busy: mail.isLoadingMore,
              onLoad: mail.loadMore,
            },
          }}
        />
      </Activity>
      {active && (
        <Suspense
          fallback={
            <DetailHeader
              title={active.subject}
              href={active.href}
              destination="Mail"
              back="Back to inbox"
              onBack={close}
            />
          }
        >
          {reader ? (
            <EmailAccountScopeProvider emailAccount={reader}>
              <HomeMailReader
                key={getListThreadKey(active.thread)}
                selection={active}
                thread={
                  mail.threads.find(
                    (row) =>
                      getListThreadKey(row) === getListThreadKey(active.thread),
                  ) ?? active.thread
                }
                onBack={close}
              />
            </EmailAccountScopeProvider>
          ) : (
            <>
              <DetailHeader
                title={active.subject}
                href={active.href}
                destination="Mail"
                back="Back to inbox"
                onBack={close}
              />
              <Empty loading={!data && !error}>Mailbox unavailable</Empty>
            </>
          )}
        </Suspense>
      )}
    </div>
  );
}

const ActiveConversation = lazy(() =>
  import("../messages/ActiveConversation").then(({ ActiveConversation }) => ({
    default: ActiveConversation,
  })),
);

export function RecentMessages() {
  const { data: status, error } = useMessagingStatus({ poll: true });
  const inbox = useConversationInbox(!!status?.running);
  const { active, all, open } = inbox;
  const { observe, statuses } = useVisiblePresence(active);
  const base = useHomeDestination("messages");
  const visit = useHomeVisit();
  const href = (chatId: string) =>
    `${base}&${new URLSearchParams({ chatId, notification: visit })}`;
  const [query, setQuery] = useState<string | null>(null);
  const term = query?.trim().toLowerCase();
  const [limit, setLimit] = useState(50);
  const matching = useMemo(
    () =>
      term
        ? indexConversations(all)
            .filter(({ searchText }) => searchText.includes(term))
            .map(({ item }) => item)
        : all,
    [all, term],
  );
  const rows = useMemo(
    () =>
      matching.slice(0, limit).map((item) => ({
        item,
        unread: item.unread > 0,
        networks: conversationNetworks(item),
      })),
    [matching, limit],
  );
  const header = active && (
    <DetailHeader
      title={active.title}
      before={
        <ConversationPresence conversation={active} statuses={statuses} />
      }
      back="Back to conversations"
      onBack={() => inbox.setSelected(null)}
      href={href(active.id)}
      destination="Messages"
    >
      {!active.members && (
        <span className={styles.threadNetwork} title={active.account}>
          {networkName(active.network)}
        </span>
      )}
    </DetailHeader>
  );
  return (
    <>
      <Activity mode={active ? "hidden" : "visible"}>
        <RecentList
          tab="messages"
          rows={rows}
          onOpen={({ item }) => open(item)}
          renderRow={({ item, networks }) => {
            const row = conversationRowProps(item, networks, observe);
            return (
              <Link
                key={item.id + (row["data-presence-rooms"] ?? "")}
                href={href(item.id)}
                onNavigate={(event: { preventDefault(): void }) => {
                  event.preventDefault();
                  open(item);
                }}
                prefetch={false}
                title={`${item.title} · ${networkName(item.network)}\n${item.preview}`}
                {...row}
              >
                <ConversationSummary
                  item={item}
                  networks={networks}
                  statuses={statuses}
                  showNetwork
                />
              </Link>
            );
          }}
          loading={inbox.isLoading || (!status && !error)}
          unavailable={!!error || !!inbox.error || !status?.running}
          search={{
            query,
            change: (value) => {
              setQuery(value);
              setLimit(50);
            },
            more:
              matching.length > limit
                ? {
                    next: limit,
                    onLoad: () => setLimit((current) => current + 50),
                  }
                : inbox.preload,
          }}
        />
      </Activity>
      {active && (
        <Suspense
          fallback={
            <>
              {header}
              <Empty loading>{null}</Empty>
            </>
          }
        >
          <div className={styles.thread}>
            <ActiveConversation inbox={inbox} compactHeader={header} />
          </div>
        </Suspense>
      )}
    </>
  );
}

function RecentList<T extends { unread: boolean }>({
  tab,
  rows,
  onOpen,
  loading,
  unavailable,
  renderRow,
  search,
  actions,
}: {
  tab: "mail" | "messages";
  rows: T[];
  onOpen: (row: T) => void;
  loading: boolean;
  unavailable: boolean;
  renderRow: (row: T) => ReactNode;
  actions?: ReactNode;
  search?: {
    query: string | null;
    change: (value: string | null) => void;
    more: ComponentProps<typeof ScrollPreload>;
  };
}) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const unread = rows.filter((item) => item.unread);
  const visible = unreadOnly && search?.query == null ? unread : rows;
  const title = panelNames[tab];
  const searchLabel = tab === "mail" ? "Search mail" : "Search conversations";
  const closeSearch =
    tab === "mail" ? "Close mail search" : "Close conversation search";
  return (
    <>
      {search && search.query !== null ? (
        <header className={styles.sectionHeader} data-home-header="">
          <button
            className={styles.iconButton}
            type="button"
            aria-label={closeSearch}
            title={closeSearch}
            onClick={() => search.change(null)}
          >
            <ArrowLeft size={16} />
          </button>
          <label className={styles.search}>
            <Search size={14} aria-hidden />
            <input
              ref={input}
              type="search"
              placeholder={searchLabel}
              aria-label={searchLabel}
              value={search.query}
              onChange={(event) => search.change(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Escape") {
                  event.preventDefault();
                  search.change(null);
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  if (visible[0]) onOpen(visible[0]);
                }
              }}
            />
          </label>
        </header>
      ) : (
        <SectionHeader tab={tab}>
          {unavailable && !loading && (
            <span className={styles.warning}>Sync paused</span>
          )}
          {actions}
          {search && (
            <button
              type="button"
              className={styles.iconButton}
              title={searchLabel}
              aria-label={searchLabel}
              onClick={() => {
                search.change("");
                requestAnimationFrame(() =>
                  input.current?.focus({ preventScroll: true }),
                );
              }}
            >
              <Search size={14} />
            </button>
          )}
          <button
            type="button"
            className={styles.filter}
            aria-pressed={unreadOnly}
            title={
              unreadOnly
                ? "Show recent conversations"
                : "Show unread from recent conversations"
            }
            onClick={() => setUnreadOnly(!unreadOnly)}
          >
            {unread.length} unread
          </button>
        </SectionHeader>
      )}
      {visible.length || (search?.more.next && !unavailable) ? (
        <div
          className={styles.list}
          key={`${unreadOnly}:${search?.query ?? ""}`}
        >
          {visible.map(renderRow)}
          {search && !unavailable && <ScrollPreload {...search.more} />}
          {!visible.length && <Empty loading>{null}</Empty>}
        </div>
      ) : (
        <Empty loading={loading}>
          {unavailable ? (
            <WorkspaceLink tab={tab}>Open {title}</WorkspaceLink>
          ) : search?.query ? (
            tab === "mail" ? (
              "No matching emails"
            ) : (
              "No matching conversations"
            )
          ) : unreadOnly ? (
            "All caught up"
          ) : tab === "mail" ? (
            "Inbox is empty"
          ) : (
            "No recent conversations"
          )}
        </Empty>
      )}
    </>
  );
}

function MailRow({ item, now }: { item: MailPreview; now: Date }) {
  const theme = useThreadRowTheme(item.accountId, item.labels);
  return (
    <Link
      href={item.href}
      onNavigate={(event: { preventDefault(): void }) => {
        event.preventDefault();
        item.open();
      }}
      prefetch={false}
      className={cn(
        styles.row,
        "border-b bg-background text-foreground hover:bg-muted/50",
        theme.className,
      )}
      style={theme.style}
      data-unread={item.unread || undefined}
      title={`${item.name} · ${item.source}\n${item.text}`}
    >
      <span className={styles.preview}>
        <span className={styles.line}>
          {item.starred && (
            <span className="size-1.5 shrink-0 rounded-full bg-yellow-400">
              <span className="sr-only">Starred</span>
            </span>
          )}
          {item.unread && (
            <span className="size-1.5 shrink-0 rounded-full bg-primary">
              <span className="sr-only">Unread</span>
            </span>
          )}
          {!!item.labels.length && (
            <span
              className={styles.mailLabels}
              title={item.labels.map((label) => label.name).join(", ")}
            >
              {item.labels.slice(0, 3).map((label) => (
                <LabelChip
                  key={label.id}
                  color={label.color}
                  name={label.name}
                  className="text-[11px] leading-[14px]"
                />
              ))}
            </span>
          )}
          <strong>{item.name}</strong>
          <small>{item.source}</small>
          {isValid(item.date) && (
            <time dateTime={item.date.toISOString()}>
              {format(item.date, isSameDay(now, item.date) ? "HH:mm" : "MMM d")}
            </time>
          )}
        </span>
        <span className={styles.text}>{item.text}</span>
      </span>
    </Link>
  );
}
