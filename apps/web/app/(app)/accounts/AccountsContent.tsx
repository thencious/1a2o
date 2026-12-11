"use client";

import { useAction } from "next-safe-action/hooks";
import Link from "next/link";
import { Trash2, MoreVertical, Settings } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { useEffect, useState } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { AlertError } from "@/components/Alert";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { LoadingContent } from "@/components/LoadingContent";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardTitle,
  CardHeader,
  CardDescription,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useUserErrors } from "@/hooks/useUserErrors";
import type { GetEmailAccountsResponse } from "@/app/api/user/email-accounts/route";
import { useAccounts } from "@/hooks/useAccounts";
import { deleteEmailAccountAction } from "@/utils/actions/user";
import { toastSuccess, toastError } from "@/components/Toast";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { prefixPath } from "@/utils/path";
import { AddAccount } from "@/app/(app)/accounts/AddAccount";
import { PageHeader } from "@/components/PageHeader";
import { PageWrapper } from "@/components/PageWrapper";
import { logOut } from "@/utils/user";
import { getAndClearAuthErrorCookie } from "@/utils/auth-cookies";
import { getActionErrorMessage } from "@/utils/error";
import { BRAND_NAME } from "@/utils/branding";
import {
  CALENDAR_SCOPES,
  SCOPES as MICROSOFT_EMAIL_SCOPES,
} from "@/utils/outlook/scopes";
import { MICROSOFT_DRIVE_SCOPES } from "@/utils/drive/scopes";
import { clearLocalMailAccountState } from "@/utils/mail-engine/clear-local-mail-account";
import { clearOfflineMailCacheForAccount } from "@/utils/offline/clear-mail-cache";
import {
  AccountOnboarding,
  type AccountOnboardingOptions,
} from "./AccountOnboarding";

export function AccountsContent({
  onboarding,
}: {
  onboarding?: AccountOnboardingOptions;
}) {
  const { data, isLoading, error, mutate } = useAccounts();
  const notification = useAccountNotifications();
  const {
    data: warnings,
    affectedMailboxes,
    error: statusError,
    mutate: refreshStatus,
  } = useUserErrors();
  const reconnectById = new Map(
    affectedMailboxes.map((mailbox) => [mailbox.id, mailbox]),
  );
  const accounts = (data?.emailAccounts ?? []).toSorted(
    (a, b) => Number(reconnectById.has(b.id)) - Number(reconnectById.has(a.id)),
  );

  return (
    <PageWrapper>
      <PageHeader title={onboarding ? "Connect your accounts" : "Accounts"} />
      {notification ? (
        <AlertError
          className="mt-4"
          title={notification.title}
          description={notification.description}
        />
      ) : null}

      {statusError && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          Could not refresh mailbox connections.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void refreshStatus()}
          >
            Retry
          </button>
        </p>
      )}

      <LoadingContent loading={isLoading} error={error}>
        {onboarding ? (
          <AccountOnboarding
            {...onboarding}
            accounts={accounts}
            reconnectById={reconnectById}
            statusKnown={warnings !== undefined}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 py-6 lg:grid-cols-2 xl:grid-cols-3">
            {accounts.map((emailAccount) => (
              <AccountItem
                key={emailAccount.id}
                emailAccount={emailAccount}
                reconnect={reconnectById.get(emailAccount.id)}
                statusKnown={warnings !== undefined}
                onAccountDeleted={mutate}
              />
            ))}
            <AddAccount />
          </div>
        )}
      </LoadingContent>
    </PageWrapper>
  );
}

function AccountItem({
  emailAccount,
  reconnect,
  statusKnown,
  onAccountDeleted,
}: {
  emailAccount: GetEmailAccountsResponse["emailAccounts"][number];
  reconnect?: { actionUrl: string; actionLabel: string };
  statusKnown: boolean;
  onAccountDeleted: () => void;
}) {
  return (
    <Card className={reconnect ? "border-amber-500/60" : undefined}>
      <CardHeader className="flex flex-row items-start gap-3 space-y-0">
        <Link
          href={prefixPath(emailAccount.id, "/automation")}
          className="flex min-w-0 flex-1 items-start gap-3 rounded-sm hover:underline focus-visible:outline-2"
        >
          <Avatar>
            <AvatarImage src={emailAccount.image || undefined} />
            <AvatarFallback>
              {emailAccount.name?.[0] || emailAccount.email[0]}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 space-y-1.5">
            <CardTitle>{emailAccount.name}</CardTitle>
            <CardDescription className="break-words">
              {emailAccount.email}
            </CardDescription>
          </div>
        </Link>
        <AccountOptionsDropdown
          emailAccount={emailAccount}
          onAccountDeleted={onAccountDeleted}
        />
      </CardHeader>
      <div className="flex items-center justify-between gap-2 px-6 pb-4 text-xs">
        {reconnect ? (
          <>
            <span className="font-medium text-amber-700 dark:text-amber-300">
              Needs reconnecting
            </span>
            <Button asChild variant="outline" size="xs">
              <Link
                href={reconnect.actionUrl}
                aria-label={`${reconnect.actionLabel} ${emailAccount.email}`}
              >
                {reconnect.actionLabel}
              </Link>
            </Button>
          </>
        ) : (
          <span className="text-muted-foreground">
            {statusKnown ? "Connected" : "Checking connection"}
          </span>
        )}
      </div>
    </Card>
  );
}

function AccountOptionsDropdown({
  emailAccount,
  onAccountDeleted,
}: {
  emailAccount: {
    id: string;
    email: string;
    isPrimary: boolean;
  };
  onAccountDeleted: () => void;
}) {
  const { execute, isExecuting } = useAction(deleteEmailAccountAction, {
    onSuccess: async () => {
      toastSuccess({
        title: "Email account deleted",
        description: "The email account has been deleted successfully.",
      });
      onAccountDeleted();
      if (emailAccount.isPrimary) {
        await logOut("/login");
      } else {
        try {
          await clearLocalMailAccountState(emailAccount.id);
        } catch {
          toastError({
            title: "Local mailbox still on this device",
            description:
              "The account was deleted. Sign out to finish removing its mail from this device.",
          });
        }
        await clearOfflineMailCacheForAccount(emailAccount.id);
      }
    },
    onError: (error) => {
      toastError({
        title: "Error deleting email account",
        description: getActionErrorMessage(error.error),
      });
      onAccountDeleted();
    },
  });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Account options">
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onClick={(e: MouseEvent<HTMLDivElement>) => e.stopPropagation()}
      >
        <DropdownMenuItem asChild>
          <Link
            href={prefixPath(emailAccount.id, "/setup")}
            className="flex items-center gap-2"
            onClick={(e: MouseEvent<HTMLAnchorElement>) => e.stopPropagation()}
          >
            <Settings className="size-4" />
            Setup
          </Link>
        </DropdownMenuItem>
        <ConfirmDialog
          trigger={
            <DropdownMenuItem
              onSelect={(e: Event) => {
                e?.preventDefault();
                e?.stopPropagation?.();
              }}
              onClick={(e: MouseEvent<HTMLDivElement>) => e.stopPropagation()}
              className="flex items-center gap-2 text-destructive focus:text-destructive"
              disabled={isExecuting}
            >
              <Trash2 className="size-4" />
              Delete
            </DropdownMenuItem>
          }
          title="Delete Account"
          description={
            emailAccount.isPrimary
              ? `Are you sure you want to delete "${emailAccount.email}"? This is your primary account. You will be logged out and need to log in again. Your oldest remaining account will become your new primary account. All data for "${emailAccount.email}" will be permanently deleted from ${BRAND_NAME}.`
              : `Are you sure you want to delete "${emailAccount.email}"? This will delete all data for it on ${BRAND_NAME}.`
          }
          confirmText="Delete"
          onConfirm={() => {
            execute({ emailAccountId: emailAccount.id });
          }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function useAccountNotifications() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [notification, setNotification] = useState<AccountNotification | null>(
    null,
  );

  useEffect(() => {
    const authErrorCookie = getAndClearAuthErrorCookie();
    const errorParam = searchParams.get("error") || authErrorCookie;
    const successParam = searchParams.get("success");

    if (errorParam) {
      const errorMessage = getAccountErrorMessage(
        errorParam,
        searchParams.get("error_description"),
      );
      setNotification(errorMessage);

      toastError({
        title: errorMessage.title,
        description: errorMessage.toastDescription,
      });

      router.replace(pathname);
      return;
    }

    if (successParam) {
      const successMessages: Record<
        string,
        { title: string; description: string }
      > = {
        account_merged: {
          title: "Account merged successfully!",
          description: "Your accounts have been merged.",
        },
        account_created_and_linked: {
          title: "Account added successfully!",
          description: "Your new account has been linked.",
        },
        tokens_updated: {
          title: "Account reconnected successfully!",
          description: "Your account permissions were refreshed.",
        },
      };

      const successMessage = successMessages[successParam] || {
        title: "Success",
        description: "Operation completed successfully.",
      };

      toastSuccess({
        title: successMessage.title,
        description: successMessage.description,
      });

      setNotification(null);
      router.replace(pathname);
    }
  }, [searchParams, router, pathname]);

  return notification;
}

type AccountNotification = {
  title: string;
  description: ReactNode;
  toastDescription: string;
};

function getAccountErrorMessage(
  errorParam: string,
  errorDescription: string | null,
): AccountNotification {
  const defaultDescription =
    errorDescription || "An error occurred. Please try again.";

  const errorMessages: Record<string, AccountNotification> = {
    account_not_found_for_merge: {
      title: "Account not found",
      description: `This account doesn't exist in ${BRAND_NAME} yet. Please select 'No, it's a new account' instead.`,
      toastDescription: `This account doesn't exist in ${BRAND_NAME} yet. Please select 'No, it's a new account' instead.`,
    },
    account_already_exists: {
      title: "Account already exists",
      description: `This account is already linked to another ${BRAND_NAME} profile. Sign in to that profile, use a different email account, or contact support if you need help.`,
      toastDescription: `This account is already linked to another ${BRAND_NAME} profile. Sign in to that profile, use a different email account, or contact support if you need help.`,
    },
    reconnect_account_mismatch: {
      title: "Wrong account signed in",
      description:
        "You signed in with a different account than the one you were reconnecting. Sign out of that provider, or pick the original account, and try again.",
      toastDescription:
        "You signed in with a different account than the one you were reconnecting. Sign out of that provider, or pick the original account, and try again.",
    },
    already_linked_to_self: {
      title: "Account already linked",
      description: "This account is already linked to your profile.",
      toastDescription: "This account is already linked to your profile.",
    },
    provider_sign_in_required: {
      title: "Provider sign-in required",
      description:
        "Connecting or reconnecting a mailbox isn't available when you signed in with an email code. Sign in with Google or Microsoft and try again.",
      toastDescription:
        "Connecting or reconnecting a mailbox isn't available when you signed in with an email code. Sign in with Google or Microsoft and try again.",
    },
    invalid_state: {
      title: "Invalid request",
      description: "The authentication request was invalid. Please try again.",
      toastDescription:
        "The authentication request was invalid. Please try again.",
    },
    editing_permission_required: {
      title: "Calendar editing permission was not granted",
      description:
        "Connect the calendar again and approve permission to edit events.",
      toastDescription:
        "Connect the calendar again and approve permission to edit events.",
    },
    connection_failed: {
      title: "Calendar connection failed",
      description: "Try connecting this calendar again.",
      toastDescription: "Try connecting this calendar again.",
    },
    invalid_state_format: {
      title: "Invalid response from provider",
      description:
        "We couldn't validate the account authorization response. Please try linking the account again. If the problem continues, contact support.",
      toastDescription:
        "We couldn't validate the account authorization response. Please try linking the account again.",
    },
    missing_code: {
      title: "Authentication failed",
      description: "Failed to receive authentication code. Please try again.",
      toastDescription:
        "Failed to receive authentication code. Please try again.",
    },
    consent_declined: {
      title: "Microsoft permissions were not granted",
      description: `Microsoft sign-in was canceled before ${BRAND_NAME} received the required permissions. Please try again and complete the consent screen.`,
      toastDescription: `Microsoft sign-in was canceled before ${BRAND_NAME} received the required permissions. Please try again and complete the consent screen.`,
    },
    admin_consent_required: {
      title: "Admin approval required",
      description: buildMicrosoftPermissionHelp(
        `Your Microsoft 365 organization requires admin approval before ${BRAND_NAME} can access this account.`,
      ),
      toastDescription: `Your Microsoft 365 organization requires admin approval before ${BRAND_NAME} can access this account. Ask your Microsoft 365 admin to approve ${BRAND_NAME}, then try again.`,
    },
    invalid_scope_configuration: {
      title: "Microsoft app setup needs attention",
      description: buildMicrosoftPermissionHelp(
        "Microsoft rejected the requested permissions for this app.",
      ),
      toastDescription:
        "Microsoft rejected the requested permissions for this app. Ask your admin to verify the delegated Microsoft Graph permissions and redirect URLs, then try again.",
    },
    consent_incomplete: {
      title: "More Microsoft permissions are required",
      description: buildMicrosoftPermissionHelp(
        `Microsoft connected the account, but did not grant all required permissions to ${BRAND_NAME}.`,
      ),
      toastDescription: `Microsoft connected the account, but did not grant all required permissions. Reconnect and approve every requested permission. If your organization restricts consent, ask your admin to approve ${BRAND_NAME} first.`,
    },
    link_failed: {
      title: "Account linking failed",
      description:
        errorDescription || "Failed to link account. Please try again.",
      toastDescription:
        errorDescription || "Failed to link account. Please try again.",
    },
  };

  return (
    errorMessages[errorParam] || {
      title: "Error",
      description: defaultDescription,
      toastDescription: defaultDescription,
    }
  );
}

function buildMicrosoftPermissionHelp(summary: string) {
  return (
    <div className="space-y-3">
      <p>
        {summary} This usually means your Microsoft 365 organization allowed
        sign-in, but did not return all of the permissions needed to finish
        connecting the account.
      </p>
      <p>
        Ask your Microsoft 365 admin to approve {BRAND_NAME} for the Microsoft
        Graph permissions below, then try again.
      </p>
      <Button asChild size="sm">
        <Link href="/login/microsoft-admin-consent">
          Open Microsoft admin approval
        </Link>
      </Button>
      <div>
        <p className="font-medium">Email and inbox connection</p>
        <PermissionList scopes={MICROSOFT_EMAIL_SCOPES} />
      </div>
      <div>
        <p className="font-medium">
          Additional permissions if you later connect other Microsoft features
        </p>
        <div className="space-y-2">
          <div>
            <p className="font-medium">Calendar</p>
            <PermissionList scopes={CALENDAR_SCOPES} />
          </div>
          <div>
            <p className="font-medium">Docs and OneDrive</p>
            <PermissionList scopes={MICROSOFT_DRIVE_SCOPES} />
          </div>
        </div>
      </div>
    </div>
  );
}

function PermissionList({ scopes }: { scopes: readonly string[] }) {
  return (
    <ul className="mt-1 list-disc space-y-1 pl-5">
      {scopes.map((scope) => (
        <li key={scope}>
          <code>{scope}</code>
        </li>
      ))}
    </ul>
  );
}
