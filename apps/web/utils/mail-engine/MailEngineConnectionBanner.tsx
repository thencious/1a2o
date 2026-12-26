"use client";

import { memo } from "react";
import { useMailboxWindow } from "@inboxzero/mail-react/use-mailbox-window";
import { WorkspaceAlert } from "@/components/workspace/WorkspaceAlerts";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { useAccount } from "@/providers/EmailAccountProvider";
import { useUserErrors } from "@/hooks/useUserErrors";
import { getAccountRecoveryAction } from "@/utils/error-messages/recovery-action";
import { mailEngineConnectionCopy } from "@inboxzero/mail-ui/connection-notice";

export const MailEngineConnectionBanner = memo(
  function MailEngineConnectionBanner() {
    const { emailAccountId, emailAccount } = useAccount();
    const { affectedMailboxes } = useUserErrors();
    const needsReconnect = affectedMailboxes.some(
      ({ id }) => id === emailAccountId,
    );
    const enabled =
      Boolean(emailAccountId) &&
      !needsReconnect &&
      !emailAccount?.account.disconnectedAt;
    const mailbox = useMailboxWindow(
      {
        accountIds: emailAccountId ? [emailAccountId] : [],
        predicate: { kind: "role", role: "inbox" },
        order: "newest_first",
        pageSize: 1,
        after: null,
      },
      { enabled },
    );
    const connection = mailbox.data?.connection;
    const copy = mailEngineConnectionCopy(connection);
    if (!enabled || !copy) return null;

    return (
      <WorkspaceAlert
        id={`mail-engine:${emailAccountId}:${connection}`}
        variant={connection === "offline" ? "status" : "warning"}
        title={copy.title}
        description={copy.description}
        action={
          copy.action && (
            <Button
              size="xs"
              variant="ghost"
              asChild
              className="text-inherit underline"
            >
              <Link href={getAccountRecoveryAction(emailAccountId).actionUrl}>
                {copy.action}
              </Link>
            </Button>
          )
        }
      />
    );
  },
);
