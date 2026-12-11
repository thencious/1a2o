"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AddAccount } from "./AddAccount";
import type { GetEmailAccountsResponse } from "@/app/api/user/email-accounts/route";
import { LinkedInContactsConnection } from "@/components/LinkedInContactsConnection";
import { MessagingConnections } from "@/components/MessagingConnections";
import { Button } from "@/components/ui/button";
import { completedOnboardingAction } from "@/utils/actions/onboarding";
import { getActionErrorMessage } from "@/utils/error";
import { prefixPath } from "@/utils/path";

export type AccountOnboardingOptions = {
  enabledProviders: ("google" | "microsoft")[];
  calendarConnections: { mailboxId: string; email: string; provider: string }[];
  beeperAvailable: boolean;
  contactsEnabled: boolean;
};

export function AccountOnboarding({
  accounts,
  reconnectById,
  statusKnown,
  enabledProviders,
  calendarConnections,
  beeperAvailable,
  contactsEnabled,
}: AccountOnboardingOptions & {
  reconnectById: ReadonlyMap<
    string,
    { actionUrl: string; actionLabel: string }
  >;
  statusKnown: boolean;
  accounts: GetEmailAccountsResponse["emailAccounts"];
}) {
  const router = useRouter();
  const [finishing, setFinishing] = useState(false);
  const [failure, setFailure] = useState("");
  const usableMailboxes = accounts.filter(
    ({ id }) => statusKnown && !reconnectById.has(id),
  );

  async function finish() {
    setFinishing(true);
    setFailure("");
    try {
      const result = await completedOnboardingAction();
      if (!result?.data?.completed)
        throw new Error(getActionErrorMessage(result ?? {}));
      router.replace("/mail?accountScope=all&split=all");
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : "Could not finish setup.",
      );
      setFinishing(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-5 py-6">
      <p className="text-sm text-muted-foreground">
        Connect the accounts you want in 1a2o. You can add more later.
      </p>

      <section
        aria-labelledby="setup-mail"
        className="space-y-3 rounded-lg border p-4"
      >
        <h2 id="setup-mail" className="font-medium">
          Mail and calendar
        </h2>
        <p className="text-sm text-muted-foreground">
          Approve mail and calendar access together for each account.
        </p>
        <ul className="divide-y text-sm">
          {accounts.map((mailbox) => {
            const { provider } = mailbox.account;
            const reconnect = reconnectById.get(mailbox.id);
            const supportsCalendar =
              (provider === "google" || provider === "microsoft") &&
              enabledProviders.includes(provider);
            const calendarConnected =
              supportsCalendar &&
              calendarConnections.some(
                (connection) =>
                  connection.mailboxId === mailbox.id &&
                  connection.provider === provider &&
                  connection.email.toLowerCase() ===
                    mailbox.email.toLowerCase(),
              );
            return (
              <li
                key={mailbox.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="min-w-0 break-words">{mailbox.email}</span>
                {!statusKnown ? (
                  <span className="text-muted-foreground">
                    Checking connection
                  </span>
                ) : reconnect || (supportsCalendar && !calendarConnected) ? (
                  <Link
                    href={
                      reconnect?.actionUrl ??
                      prefixPath(mailbox.id, "/permissions/consent")
                    }
                    className="underline"
                  >
                    {reconnect?.actionLabel ?? "Allow calendar access"}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">
                    {calendarConnected
                      ? "Mail and calendar connected"
                      : "Mail connected"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <AddAccount
          providers={enabledProviders}
          helperText={
            contactsEnabled
              ? "Approve contacts access in the provider prompt to import your address book."
              : null
          }
        />
      </section>

      {beeperAvailable && (
        <section
          aria-labelledby="setup-messages"
          className="space-y-3 rounded-lg border p-4"
        >
          <h2 id="setup-messages" className="font-medium">
            Messages
          </h2>
          <MessagingConnections />
        </section>
      )}

      <section
        aria-labelledby="setup-contacts"
        className="flex items-center justify-between gap-3 rounded-lg border p-4"
      >
        <div>
          <h2 id="setup-contacts" className="font-medium">
            LinkedIn contacts
          </h2>
          <p className="text-sm text-muted-foreground">
            Connect LinkedIn to import your connections.
          </p>
        </div>
        <LinkedInContactsConnection />
      </section>

      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <Button
        onClick={finish}
        loading={finishing}
        disabled={!usableMailboxes.length}
      >
        Open All inboxes
      </Button>
    </div>
  );
}
