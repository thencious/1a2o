"use client";
import { MailShellSidebar } from "@/app/(app)/[emailAccountId]/mail/MailShellSidebar";
import { useSidebarAccount } from "@/hooks/useSidebarAccount";

export function SideNav({
  isMobileNavOpen,
  onMobileNavOpenChange,
}: {
  isMobileNavOpen: boolean;
  onMobileNavOpenChange: (open: boolean) => void;
}) {
  const { isAllAccounts } = useSidebarAccount();
  const close = () => onMobileNavOpenChange(false);
  return (
    <MailShellSidebar
      activeType={null}
      activeLabelId={null}
      activeFolderId={null}
      isAllAccounts={isAllAccounts}
      onMailboxItemDeleted={async () => undefined}
      onNavigate={close}
      isMobileNavOpen={isMobileNavOpen}
      onMobileNavOpenChange={onMobileNavOpenChange}
    />
  );
}
