"use client";
import { MailShellSidebar } from "@/app/(app)/[emailAccountId]/mail/MailShellSidebar";
import { useSidebarAccount } from "@/hooks/useSidebarAccount";

function noop() {}

export function SideNav() {
  const { isAllAccounts } = useSidebarAccount();
  return (
    <MailShellSidebar
      activeType={null}
      activeLabelId={null}
      activeFolderId={null}
      isAllAccounts={isAllAccounts}
      onMailboxItemDeleted={async () => undefined}
      onNavigate={noop}
      isMobileNavOpen={false}
      onMobileNavOpenChange={noop}
    />
  );
}
