"use client";

import { useId, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { GetEmailAccountsResponse } from "@/app/api/user/email-accounts/route";
import {
  EmailAccountScopeProvider,
  useAccount,
} from "@/providers/EmailAccountProvider";
import { CalendarConnections } from "@/app/(app)/[emailAccountId]/calendars/CalendarConnections";
import { BookingLinksSection } from "@/app/(app)/[emailAccountId]/calendars/BookingLinksSection";
import { AvailabilitySection } from "@/app/(app)/[emailAccountId]/calendars/AvailabilitySection";
import { CalendarSettings } from "@/app/(app)/[emailAccountId]/calendars/CalendarSettings";
import { TimezoneDetector } from "@/components/TimezoneDetector";
import { CalendarArchiveSettings } from "./CalendarArchiveSettings";
import { CalendarDefaultsSettings } from "./CalendarDefaultsSettings";

export function CalendarSettingsSection({
  accounts,
}: {
  accounts: GetEmailAccountsResponse["emailAccounts"];
}) {
  const { emailAccountId } = useAccount();
  const params = useSearchParams();
  const selectId = useId();
  const [selected, setSelected] = useState<string>();
  const selectedId =
    selected ?? params.get("calendarAccount") ?? emailAccountId;
  const account =
    accounts.find((account) => account.id === selectedId) ?? accounts[0];
  if (!account)
    return (
      <p className="text-sm text-muted-foreground">
        Connect a mailbox to configure calendars.
      </p>
    );

  return (
    <div className="space-y-5">
      <CalendarDefaultsSettings />
      <CalendarArchiveSettings />
      <section className="space-y-2 rounded-lg border bg-card p-4">
        <label htmlFor={selectId} className="block text-sm font-medium">
          Mailbox for calendar settings
        </label>
        <select
          id={selectId}
          className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground"
          value={account.id}
          onChange={(event) => setSelected(event.target.value)}
        >
          {accounts.map((item) => (
            <option key={item.id} value={item.id}>
              {item.email}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">
          Manage connections, booking links, availability, and timezone for this
          mailbox. The calendar month view combines all accounts.
        </p>
      </section>
      <EmailAccountScopeProvider key={account.id} emailAccount={account}>
        <div className="space-y-4">
          <TimezoneDetector />
          <CalendarConnections />
          <BookingLinksSection />
          <AvailabilitySection />
          <CalendarSettings />
        </div>
      </EmailAccountScopeProvider>
    </div>
  );
}
