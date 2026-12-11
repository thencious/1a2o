"use client";

import Link from "next/link";
import { useState } from "react";
import { useOptionalMailClient } from "@inboxzero/mail-react/MailEngineProvider";
import { useMailEngineDemand } from "@/utils/mail-engine/MailEngineHost";
import { retryInboundMailAction } from "@/utils/actions/attention";
import { usePathname, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { useAction } from "next-safe-action/hooks";
import { AppAlertBanner } from "@/app/(app)/AppAlertBanner";
import { Button } from "@/components/ui/button";
import { toastError, toastSuccess } from "@/components/Toast";
import { getActionErrorMessage } from "@/utils/error";
import { clearUserErrorMessagesAction } from "@/utils/actions/error-messages";
import { useUserErrors } from "@/hooks/useUserErrors";
import { useAttention } from "@/hooks/useAttention";
import {
  ACCOUNT_DISCONNECTED_ERROR_TYPE,
  CALENDAR_DISCONNECTED_ERROR_TYPE,
} from "@/utils/config";
import type { BeeperStatus } from "@/utils/beeper/types";
import { messagingConnectionWarnings } from "@/utils/beeper/connection-warnings";
import { useAccount } from "@/providers/EmailAccountProvider";
import { prefixPath } from "@/utils/path";

function RetryInboundMail({ accountId }: { accountId: string }) {
  useMailEngineDemand();
  const client = useOptionalMailClient();
  const [busy, setBusy] = useState(false);
  const { mutate } = useAttention();
  async function retry() {
    setBusy(true);
    try {
      const [check, sync] = await Promise.allSettled([
        retryInboundMailAction({ accountId }),
        accountId !== "monitor" ? client?.requestSync([accountId]) : undefined,
      ]);
      if (check.status === "rejected") throw check.reason;
      if (!check.value?.data?.verified) {
        toastError({
          description:
            check.value?.serverError ||
            "Incoming mail is still unavailable. Automatic retries will continue.",
        });
      } else if (
        sync.status === "rejected" ||
        sync.value?.status === "rejected"
      ) {
        toastError({
          description:
            "Mailbox access is working, but the inbox refresh could not start. Open Mail and retry.",
        });
      } else {
        toastSuccess({
          description: sync.value
            ? "Incoming mail verified. Inbox refresh requested."
            : "Incoming mail check succeeded.",
        });
      }
      await mutate();
    } catch {
      toastError({
        description: "Could not verify incoming mail. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button
      size="xs"
      variant="ghost"
      className="text-inherit underline"
      disabled={busy}
      onClick={retry}
    >
      {busy
        ? "Checking…"
        : accountId === "monitor"
          ? "Retry check"
          : "Retry sync"}
    </Button>
  );
}

export function ErrorMessages({
  checkBeeper = false,
  checkLinkedIn = false,
}: {
  checkBeeper?: boolean;
  checkLinkedIn?: boolean;
}) {
  const { emailAccountId } = useAccount();
  const { data: attention } = useAttention();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const {
    data: errorMessages,
    affectedMailboxes,
    mutate,
  } = useUserErrors(true);
  const { data: beeper } = useSWR<BeeperStatus>(
    checkBeeper ? "/api/user/messages/status" : null,
    { refreshInterval: 15_000, revalidateOnFocus: true },
  );
  const { data: linkedin } = useSWR<{ requiresReconnect: boolean }>(
    checkLinkedIn ? "/api/user/messages/contacts/linkedin" : null,
    { refreshInterval: 60_000, revalidateOnFocus: true },
  );
  const { execute: clearErrorMessages, isExecuting } = useAction(
    clearUserErrorMessagesAction,
    {
      onSuccess: () => mutate(),
      onError: ({ error }) =>
        toastError({ description: getActionErrorMessage(error) }),
    },
  );

  const {
    [ACCOUNT_DISCONNECTED_ERROR_TYPE]: disconnected,
    [CALENDAR_DISCONNECTED_ERROR_TYPE]: calendarDisconnected,
    ...otherErrors
  } = errorMessages ?? {};
  const warnings: {
    id: string;
    message: string;
    actionUrl?: string;
    actionLabel?: string;
    retryAccountId?: string;
  }[] = [];
  for (const incident of attention?.inboundWarnings ?? []) {
    const recovery = affectedMailboxes.find(({ id }) => id === incident.id);
    warnings.push({
      id: `inbound:${incident.id}:${incident.since}`,
      message: incident.message,
      actionUrl: recovery?.actionUrl,
      actionLabel: recovery?.actionLabel,
      retryAccountId: recovery ? undefined : incident.id,
    });
  }
  if (disconnected)
    warnings.push({
      ...disconnected,
      id: `mail:${JSON.stringify(affectedMailboxes.map(({ id }) => id))}`,
    });
  if (calendarDisconnected)
    warnings.push({
      ...calendarDisconnected,
      id: `calendar:${calendarDisconnected.message}:${calendarDisconnected.actionUrl}`,
    });
  if (emailAccountId) {
    const messagesPath = prefixPath(emailAccountId, "/messages");
    for (const warning of messagingConnectionWarnings(beeper)) {
      const params = new URLSearchParams(
        pathname === messagesPath ? searchParams.toString() : "",
      );
      params.set("connection", warning.target?.source ?? "beeper");
      if (warning.target?.source === "direct" && warning.target.networkKey)
        params.set("network", warning.target.networkKey);
      else params.delete("network");
      warnings.push({
        ...warning,
        actionUrl: `${messagesPath}?${params}`,
        actionLabel: "Open connection settings",
      });
    }
    if (linkedin?.requiresReconnect)
      warnings.push({
        id: "linkedin-contacts",
        message: "LinkedIn contacts need to reconnect to resume sync.",
        actionUrl: prefixPath(emailAccountId, "/contacts"),
        actionLabel: "Open Contacts",
      });
  }
  const errors = Object.values(otherErrors);
  const hasMultipleErrors = errors.length > 1;
  const singleError = errors.length === 1 ? errors[0] : null;

  return (
    <>
      {warnings.map((warning) => (
        <AppAlertBanner
          key={warning.id}
          id={warning.id}
          variant="warning"
          title={warning.message}
          action={
            warning.retryAccountId ? (
              <RetryInboundMail accountId={warning.retryAccountId} />
            ) : (
              warning.actionUrl && (
                <Button
                  asChild
                  size="xs"
                  variant="ghost"
                  className="text-inherit underline"
                >
                  <Link href={warning.actionUrl}>
                    {warning.actionLabel || "Reconnect"}
                  </Link>
                </Button>
              )
            )
          }
        />
      ))}
      {errors.length > 0 && (
        <AppAlertBanner
          id={JSON.stringify(
            errors.map(({ message, actionUrl }) => [message, actionUrl]),
          )}
          title="Action Required"
          description={
            <ul className="list-none space-y-1">
              {errors.map((error) => (
                <li key={error.message}>
                  {error.message}
                  {hasMultipleErrors && error.actionUrl ? (
                    <Link className="ml-2 underline" href={error.actionUrl}>
                      {error.actionLabel || "Fix this"}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          }
          action={
            <div className="flex items-center gap-2">
              {singleError?.actionUrl ? (
                <Button asChild variant="red" size="sm">
                  <Link href={singleError.actionUrl}>
                    {singleError.actionLabel || "Fix this"}
                  </Link>
                </Button>
              ) : null}
              <Button
                variant={singleError?.actionUrl ? "ghost" : "red"}
                size="sm"
                loading={isExecuting}
                onClick={() => clearErrorMessages()}
              >
                I've fixed them
              </Button>
            </div>
          }
        />
      )}
    </>
  );
}
