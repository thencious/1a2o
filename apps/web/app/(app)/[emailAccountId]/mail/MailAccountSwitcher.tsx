"use client";

import { MailAccountSwitcherTrigger } from "@inboxzero/mail-ui/MailAccountSwitcherTrigger";
import { memo, useRef, useState } from "react";
import Link from "next/link";
import {
  CheckIcon,
  ChevronDownIcon,
  MailsIcon,
  PlusIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import type { GetEmailAccountsResponse } from "@/app/api/user/email-accounts/route";
import { AllAccountsSelectionDialog } from "@/app/(app)/[emailAccountId]/mail/AllAccountsSelectionDialog";
import { ProfileImage } from "@/components/ProfileImage";
import { Kbd } from "@/components/Kbd";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAccount } from "@/providers/EmailAccountProvider";
import { useAccounts } from "@/hooks/useAccounts";
import {
  formatShortcutKeys,
  getShortcut,
  getShortcutHint,
} from "@/lib/shortcuts/registry";
import { getMailAccountUrl } from "@/app/(app)/[emailAccountId]/mail/mail-account-url";
import { getInboxZeroDesktopApp } from "@/utils/desktop-app";
import { useMailAccountTheme } from "@/providers/MailAccountThemeProvider";
import styles from "./mail-toolbar.module.css";

export const MailAccountSwitcher = memo(function MailAccountSwitcher({
  isAllAccounts,
  isDesktopApp,
  onSelectAccount,
  onSelectAll,
}: {
  isAllAccounts: boolean;
  isDesktopApp: boolean;
  onSelectAccount: (accountId: string) => void;
  onSelectAll: () => void;
}) {
  const { data, mutate } = useAccounts();
  const { emailAccount } = useAccount();
  const [isSelectionOpen, setIsSelectionOpen] = useState(false);
  const menuTheme = useMailAccountTheme(
    isAllAccounts ? null : emailAccount?.id,
  );

  const accounts = data?.emailAccounts ?? [];
  const activeLabel = isAllAccounts
    ? "All accounts"
    : emailAccount?.name || emailAccount?.email || "Choose account";
  const activeEmail =
    !isAllAccounts && emailAccount?.name ? emailAccount.email : null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={!data}>
          <MailAccountSwitcherTrigger
            className={styles.accountButton}
            icon={
              isAllAccounts || !emailAccount ? (
                <MailsIcon className={styles.allIcon} />
              ) : (
                <ProfileImage
                  className="size-5 shrink-0"
                  image={emailAccount.image}
                  label={activeLabel}
                />
              )
            }
            indicator={
              <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
            }
            label={activeLabel}
            email={activeEmail}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          collisionPadding={8}
          className="mail-account-theme w-80 max-w-[calc(100vw-1rem)] rounded-2xl p-2 shadow-xl"
          style={menuTheme}
          // A focused trigger reopens the menu on ArrowUp/ArrowDown, which
          // would swallow mail list navigation after closing the switcher.
          onCloseAutoFocus={(event) => event.preventDefault()}
          side="bottom"
          sideOffset={8}
        >
          {accounts.length > 1 ? (
            <>
              <div className="flex items-stretch gap-1">
                <DropdownMenuItem
                  className="min-w-0 flex-1 gap-3 rounded-xl p-3"
                  onSelect={onSelectAll}
                >
                  <AllAccountsIcon />
                  <span className="flex-1 font-medium">All accounts</span>
                  {isAllAccounts && <CurrentAccountCheck />}
                  {isDesktopApp && (
                    <Kbd className="shrink-0">
                      {getShortcutHint("switchAllAccounts")}
                    </Kbd>
                  )}
                </DropdownMenuItem>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuItem
                      aria-label="Choose accounts"
                      className="w-10 justify-center rounded-xl p-0 text-muted-foreground"
                      onSelect={() => setIsSelectionOpen(true)}
                    >
                      <SlidersHorizontalIcon />
                    </DropdownMenuItem>
                  </TooltipTrigger>
                  <TooltipContent side="right">Choose accounts</TooltipContent>
                </Tooltip>
              </div>
              <DropdownMenuSeparator />
            </>
          ) : null}
          <div className="-mx-2 overflow-hidden">
            {accounts.map((account, index) => (
              <AccountItem
                account={account}
                isActive={!isAllAccounts && account.id === emailAccount?.id}
                isDesktopApp={isDesktopApp}
                key={account.id}
                onSelect={onSelectAccount}
                shortcutKey={
                  isDesktopApp
                    ? getShortcut("switchAccount").keys[index]
                    : undefined
                }
              />
            ))}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild className="gap-3 rounded-xl p-3">
            <Link href="/accounts">
              <span className="flex size-8 items-center justify-center rounded-full bg-muted">
                <PlusIcon className="size-4" />
              </span>
              <span className="font-medium text-muted-foreground">
                Add or manage accounts
              </span>
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {isSelectionOpen ? (
        <AllAccountsSelectionDialog
          emailAccounts={accounts}
          onClose={() => setIsSelectionOpen(false)}
          onSaved={mutate}
        />
      ) : null}
    </>
  );
});

function AccountItem({
  account,
  isActive,
  isDesktopApp,
  onSelect,
  shortcutKey,
}: {
  account: GetEmailAccountsResponse["emailAccounts"][number];
  isActive: boolean;
  isDesktopApp: boolean;
  onSelect: (accountId: string) => void;
  shortcutKey: string | undefined;
}) {
  // Radix onSelect receives a CustomEvent without metaKey/ctrlKey.
  const openInNewWindow = useRef(false);
  const accountTheme = useMailAccountTheme(account.id);

  return (
    <DropdownMenuItem
      className="mail-account-theme mail-account-menu-row gap-3 rounded-none px-5 py-3"
      style={accountTheme}
      onPointerDown={(event) => {
        openInNewWindow.current =
          isDesktopApp && isDesktopNewWindowClick(event);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          openInNewWindow.current =
            isDesktopApp && isDesktopNewWindowClick(event);
        }
      }}
      onSelect={() => {
        const shouldOpenWindow = openInNewWindow.current;
        openInNewWindow.current = false;
        if (shouldOpenWindow) {
          const openWindow = getInboxZeroDesktopApp()?.openWindow;
          if (openWindow) {
            openWindow(getMailAccountUrl(account.id, "")).catch(() => {});
            return;
          }
        }
        onSelect(account.id);
      }}
    >
      <ProfileImage
        className="size-10"
        image={account.image}
        label={account.name || account.email}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">
          {account.name || account.email}
        </span>
        {account.name ? (
          <span className="block truncate text-muted-foreground text-xs">
            {account.email}
          </span>
        ) : null}
      </span>
      {isActive && <CurrentAccountCheck />}
      {shortcutKey && (
        <Kbd className="shrink-0">
          {formatShortcutKeys({
            ...getShortcut("switchAccount"),
            display: [shortcutKey.replace("mod+", "modorctrl+")],
          })}
        </Kbd>
      )}
    </DropdownMenuItem>
  );
}

function CurrentAccountCheck() {
  return <CheckIcon aria-label="Current account" className="size-4 shrink-0" />;
}

function AllAccountsIcon() {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center gap-0.5 rounded-full bg-muted">
      <span className="size-2 rounded-full bg-muted-foreground/90" />
      <span className="size-2 rounded-full bg-muted-foreground/60" />
      <span className="size-2 rounded-full bg-muted-foreground/40" />
    </span>
  );
}

function isDesktopNewWindowClick(event: {
  metaKey: boolean;
  ctrlKey: boolean;
}) {
  return event.metaKey || event.ctrlKey;
}
