import { Archive, Mail, MailOpen, Star, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { EmailThread } from "@/components/email-list/EmailThread";
import { useThread } from "@/hooks/useThread";
import { useMailAccountTheme } from "@/providers/MailAccountThemeProvider";
import { isThreadUnread } from "../mail/read-state";
import { isThreadStarred } from "../mail/star-state";
import {
  getListThreadKey,
  indexMailRows,
  type ListThread,
} from "../mail/types";
import { useThreadActions } from "../mail/use-thread-actions";
import { DetailHeader, Empty } from "./HomeSection";
import styles from "./home.module.css";

export type OpenMail = {
  accountId: string;
  thread: ListThread;
  subject: string;
  href: string;
};

export default function HomeMailReader({
  selection,
  thread,
  onBack,
}: {
  selection: OpenMail;
  thread: ListThread;
  onBack: () => void;
}) {
  const { accountId, subject, href } = selection;
  const theme = useMailAccountTheme(accountId);
  const {
    data,
    error,
    isLoading,
    mutate,
    localAvailability: local,
  } = useThread(
    { id: thread.id, emailAccountId: accountId },
    { includeDrafts: true, localMail: true, foreground: true },
  );
  const messages = data?.thread.messages;
  const rows = useMemo(
    () => indexMailRows([thread], accountId),
    [thread, accountId],
  );
  const actions = useThreadActions({ emailAccountId: accountId, rows });
  const key = getListThreadKey(thread);
  const unread = isThreadUnread(thread.messages);
  const starred = isThreadStarred(thread.messages);
  const attempted = useRef(false);
  const [pending, setPending] = useState(false);
  const { markRead } = actions;

  // Wait for the actual conversation before marking it read. A subsequent
  // manual "mark unread" must not trigger another automatic read.
  useEffect(() => {
    if (attempted.current || !messages?.length || !unread) return;
    attempted.current = true;
    markRead([key]);
  }, [key, markRead, messages?.length, unread]);

  async function run(action: () => Promise<string[]>, close = false) {
    if (pending) return;
    setPending(true);
    try {
      const accepted = await action();
      if (close && accepted.includes(key)) onBack();
    } finally {
      setPending(false);
    }
  }
  const controls = [
    {
      label: starred ? "Unstar" : "Star",
      Icon: Star,
      onClick: () => run(() => actions.setStarredState([key], !starred)),
    },
    {
      label: unread ? "Mark as read" : "Mark as unread",
      Icon: unread ? MailOpen : Mail,
      onClick: () => {
        attempted.current = true;
        return run(() => actions.setReadState([key], unread), !unread);
      },
    },
    {
      label: "Archive",
      Icon: Archive,
      onClick: () => run(() => actions.archive([key]), true),
    },
    {
      label: "Move to trash",
      Icon: Trash2,
      onClick: () => run(() => actions.trash([key]), true),
    },
  ];
  return (
    <>
      <DetailHeader
        title={subject}
        back="Back to inbox"
        onBack={onBack}
        href={href}
        destination="Mail"
      >
        {controls.map(({ label, Icon, onClick }) => (
          <button
            key={label}
            type="button"
            className={styles.iconButton}
            title={label}
            aria-label={label}
            disabled={pending}
            onClick={onClick}
          >
            <Icon
              size={15}
              fill={Icon === Star && starred ? "currentColor" : "none"}
            />
          </button>
        ))}
      </DetailHeader>
      <div
        className={`mail-account-theme mail-account-reader bg-background text-foreground ${styles.mailReader}`}
        data-mail-reader-account-id={accountId}
        data-command-context={JSON.stringify({
          tab: "mail",
          emailAccountId: accountId,
          threadId: thread.id,
          messageId: messages?.at(-1)?.id,
        })}
        style={theme}
      >
        {local?.nextPage && (
          <button
            type="button"
            className={styles.filter}
            disabled={local.loadingMore}
            onClick={() => local.loadMore()}
          >
            {local.loadingMore ? "Loading…" : "Load older messages"}
          </button>
        )}
        {messages?.length ? (
          <EmailThread
            messages={messages}
            missingBodyIds={local?.missingBodyIds}
            bodyLoadFailed={local?.bodyLoadFailed}
            outgoing={local?.outgoing}
            sendOperationIds={local?.sendOperationIds}
            enableArrowNavigation={false}
            enableMessageNavigation={false}
            refetch={mutate}
            showReplyButton
            onMarkDone={() => run(() => actions.archive([key]), true)}
            onThreadDiscarded={local?.nextPage ? undefined : onBack}
          />
        ) : (
          <Empty loading={isLoading && !error}>
            <button type="button" onClick={() => mutate()}>
              Couldn’t load email · Retry
            </button>
          </Empty>
        )}
      </div>
    </>
  );
}
