"use client";

import useSWR, { useSWRConfig } from "swr";
import { useSearchParams } from "next/navigation";
import { TabSelect } from "@/components/TabSelect";
import { AIActionSettings } from "./AIActionSettings";
import { ChatGPTConnection } from "@/components/assistant-chat/ChatGPTConnection";
import { LinkedInContactsConnection } from "@/components/LinkedInContactsConnection";
import { ConversationSettings } from "@/app/(app)/[emailAccountId]/messages/ConversationSettings";
import Link from "next/link";
import { MobileDevicesSettings } from "./MobileDevicesSettings";
import { TaskPreferences } from "./TaskPreferences";
import { CloudSyncSettings } from "./CloudSyncSettings";
import type { MouseEvent } from "react";
import {
  Activity,
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ChevronRightIcon,
  CalendarIcon,
  CreditCardIcon,
  MailIcon,
  MessageCircleIcon,
  MessagesSquareIcon,
  PlugIcon,
  SendIcon,
  SparklesIcon,
  UserIcon,
  UsersIcon,
  WebhookIcon,
} from "lucide-react";
import { ApiKeysSection } from "@/app/(app)/[emailAccountId]/settings/ApiKeysSection";
import { McpSection } from "@/app/(app)/[emailAccountId]/settings/McpSection";
import { EmailOtpSection } from "@/app/(app)/settings/EmailOtpSection";
import { AppearanceSection } from "@/app/(app)/settings/AppearanceSection";
import { TeamSection } from "@/app/(app)/settings/TeamSection";
import { BillingSection } from "@/app/(app)/[emailAccountId]/settings/BillingSection";
import { CleanupDraftsSection } from "@/app/(app)/[emailAccountId]/settings/CleanupDraftsSection";
import { SentMessageOpenTrackingSetting } from "@/app/(app)/[emailAccountId]/settings/SentMessageOpenTrackingSetting";
import { SentWithSignatureSection } from "@/app/(app)/[emailAccountId]/settings/SentWithSignatureSection";
import { useSlackNotifications } from "@/app/(app)/[emailAccountId]/settings/ConnectedAppsSection";
import { DeleteSection } from "@/app/(app)/[emailAccountId]/settings/DeleteSection";
import { ModelSection } from "@/app/(app)/[emailAccountId]/settings/ModelSection";
import { DecisionModelSection } from "@/app/(app)/[emailAccountId]/settings/DecisionModelSection";
import { OrgAnalyticsConsentSection } from "@/app/(app)/[emailAccountId]/settings/OrgAnalyticsConsentSection";
import { ResetAnalyticsSection } from "@/app/(app)/[emailAccountId]/settings/ResetAnalyticsSection";
import { WebhookSection } from "@/app/(app)/[emailAccountId]/settings/WebhookSection";
import { CopyRulesSection } from "@/app/(app)/[emailAccountId]/settings/CopyRulesSection";
import { RuleImportExportSetting } from "@/app/(app)/[emailAccountId]/assistant/settings/RuleImportExportSetting";
import { ToggleAllRulesSection } from "@/app/(app)/[emailAccountId]/settings/ToggleAllRulesSection";
import type { GetEmailAccountsResponse } from "@/app/api/user/email-accounts/route";
import { LoadingContent } from "@/components/LoadingContent";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Item,
  ItemCard,
  ItemContent,
  ItemSeparator,
  ItemTitle,
  ItemActions,
} from "@/components/ui/item";
import { useAccounts } from "@/hooks/useAccounts";
import { useMessagingChannels } from "@/hooks/useMessagingChannels";
import { usePremium } from "@/hooks/usePremium";
import { useUser } from "@/hooks/useUser";
import { useAccount } from "@/providers/EmailAccountProvider";
import { cn } from "@/utils";
import { env } from "@/env";
import { hasOrganizationAdminRole } from "@/utils/organizations/roles";
import { WorkspaceViewSetting } from "./WorkspaceViewSetting";
import { CalendarSettingsSection } from "./CalendarSettingsSection";

const sections = [
  { id: "general", label: "General" },
  { id: "mail", label: "Mail" },
  { id: "messages", label: "Messages" },
  { id: "calendars", label: "Calendars" },
  { id: "tasks", label: "Tasks & Notes" },
  { id: "contacts", label: "Contacts" },
  { id: "chat", label: "Chat" },
  { id: "agents", label: "Agents" },
  { id: "ai", label: "AI actions" },
  { id: "tools", label: "Tools" },
] as const;
type Section = (typeof sections)[number]["id"];

function subscribeHashChange(listener: () => void) {
  window.addEventListener("hashchange", listener);
  window.addEventListener("popstate", listener);
  return () => {
    window.removeEventListener("hashchange", listener);
    window.removeEventListener("popstate", listener);
  };
}
function SettingsPanel({
  active,
  children,
}: {
  active: boolean;
  children: React.ReactNode;
}) {
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  if (!visited && !active) return null;
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-5xl space-y-12 px-4 py-9 sm:px-8">
          {children}
        </div>
      </div>
    </Activity>
  );
}

export function SettingsContent() {
  const params = useSearchParams();
  const hash = useSyncExternalStore(
    subscribeHashChange,
    () => window.location.hash,
    () => "",
  );
  const requested = params.get("section");
  const section: Section =
    sections.find((item) => item.id === requested)?.id ??
    (params.has("calendarAccount") || hash === "#calendar-settings"
      ? "calendars"
      : params.has("slack_email_account_id") || hash === "#email-updates"
        ? "mail"
        : "general");
  const { mutate } = useSWRConfig();
  const refreshContacts = useCallback(
    () => mutate("/api/user/messages/contacts"),
    [mutate],
  );
  const { emailAccountId: activeEmailAccountId } = useAccount();
  const { data, isLoading, error } = useAccounts();
  const { canManageBilling } = usePremium();
  const { data: user } = useUser();
  const [expandedAccountId, setExpandedAccountId] = useState<string | null>(
    null,
  );

  const organizationMembership = user?.members?.find(
    (member) => member.emailAccountId === activeEmailAccountId,
  );
  // No membership means no organization yet â€” the invite modal then creates one.
  const canInviteMembers =
    !!user &&
    !!activeEmailAccountId &&
    (!organizationMembership ||
      hasOrganizationAdminRole(organizationMembership.role));

  const handleSlackConnected = useCallback(
    (connectedEmailAccountId: string | null) => {
      setExpandedAccountId(
        connectedEmailAccountId ?? activeEmailAccountId ?? null,
      );
    },
    [activeEmailAccountId],
  );

  useSlackNotifications({
    enabled: section === "mail",
    onSlackConnected: handleSlackConnected,
  });

  const emailAccounts = useMemo(() => {
    const accounts = data?.emailAccounts ?? [];
    return [...accounts].sort((a, b) => {
      if (a.id === activeEmailAccountId) return -1;
      if (b.id === activeEmailAccountId) return 1;
      return 0;
    });
  }, [activeEmailAccountId, data?.emailAccounts]);

  return (
    <div
      data-theme="settings"
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
    >
      <header className="mx-auto w-full max-w-5xl shrink-0 pt-3">
        <h1 className="sr-only">Settings</h1>
        <nav aria-label="Settings sections" className="overflow-x-auto">
          <TabSelect<Section>
            variant="pill"
            className="w-max min-w-full gap-1 whitespace-nowrap px-4 py-2 sm:px-8"
            options={[...sections]}
            selected={section}
            onSelect={(id: Section) => {
              if (id !== section)
                window.history.pushState(
                  null,
                  "",
                  id === "general" ? "/settings" : "/settings?section=" + id,
                );
            }}
          />
        </nav>
      </header>
      <div
        className="min-h-0 flex-1 overflow-hidden"
        aria-label="Settings content"
      >
        <SettingsPanel active={section === "mail"}>
          <SettingsGroup
            icon={<MailIcon className="size-5" />}
            title="Email Accounts"
          >
            <LoadingContent loading={isLoading} error={error}>
              <div className="space-y-3">
                {emailAccounts.map((emailAccount) => (
                  <EmailAccountSettingsCard
                    key={emailAccount.id}
                    emailAccount={emailAccount}
                    allAccounts={emailAccounts}
                    expanded={expandedAccountId === emailAccount.id}
                    onToggle={() =>
                      setExpandedAccountId((current) =>
                        current === emailAccount.id ? null : emailAccount.id,
                      )
                    }
                  />
                ))}

                <Button asChild variant="outline">
                  <Link href="/accounts">
                    <MailIcon className="mr-2 size-4" />
                    Add Account
                  </Link>
                </Button>
              </div>
            </LoadingContent>
          </SettingsGroup>
        </SettingsPanel>
        <SettingsPanel active={section === "ai"}>
          <AIActionSettings />
        </SettingsPanel>
        <SettingsPanel active={section === "messages"}>
          <ConversationSettings />
        </SettingsPanel>
        <SettingsPanel active={section === "contacts"}>
          <SettingsGroup title="Contact sources">
            <ItemCard>
              <Item size="sm">
                <ItemContent>
                  <ItemTitle>LinkedIn connections</ItemTitle>
                </ItemContent>
                <ItemActions>
                  <LinkedInContactsConnection onChange={refreshContacts} />
                </ItemActions>
              </Item>
            </ItemCard>
            {activeEmailAccountId && (
              <Button asChild variant="outline">
                <Link href={`/${activeEmailAccountId}/contacts`}>
                  Manage contact sources
                </Link>
              </Button>
            )}
          </SettingsGroup>
        </SettingsPanel>
        <SettingsPanel active={section === "tasks"}>
          <TaskPreferences />
          <CloudSyncSettings />
          {activeEmailAccountId && (
            <SettingsGroup title="Task automation">
              <div className="rounded-lg border bg-card p-4">
                <Button asChild variant="outline">
                  <Link
                    href={`/${activeEmailAccountId}/automation?domain=tasks`}
                  >
                    Edit task, deadline and calendar rules
                  </Link>
                </Button>
              </div>
            </SettingsGroup>
          )}
        </SettingsPanel>
        <SettingsPanel active={section === "agents"}>
          <ItemCard>
            <WorkspaceViewSetting section="agents" />
          </ItemCard>
        </SettingsPanel>
        <SettingsPanel active={section === "chat"}>
          <ItemCard className="space-y-3 p-4">
            <ChatGPTConnection inlineAccount />
          </ItemCard>
        </SettingsPanel>
        <SettingsPanel active={section === "calendars"}>
          <SettingsGroup
            id="calendar-settings"
            icon={<CalendarIcon className="size-5" />}
            title="Calendars"
          >
            <ItemCard>
              <WorkspaceViewSetting section="calendars" />
            </ItemCard>
            <LoadingContent loading={isLoading} error={error}>
              <CalendarSettingsSection
                key={params.get("calendarAccount") ?? ""}
                accounts={emailAccounts}
              />
            </LoadingContent>
          </SettingsGroup>
        </SettingsPanel>
        <SettingsPanel active={section === "general"}>
          <SettingsGroup title="Preferences">
            <ItemCard>
              <AppearanceSection />
              <ItemSeparator />
              <LinkBrowserSetting />
            </ItemCard>
          </SettingsGroup>
          {!env.NEXT_PUBLIC_BYPASS_PREMIUM_CHECKS && canManageBilling && (
            <SettingsGroup
              icon={<CreditCardIcon className="size-5" />}
              title="Billing"
            >
              <ItemCard>
                <BillingSection />
              </ItemCard>
            </SettingsGroup>
          )}

          {canInviteMembers && (
            <SettingsGroup icon={<UsersIcon className="size-5" />} title="Team">
              <ItemCard>
                <TeamSection
                  organizationId={organizationMembership?.organizationId}
                />
              </ItemCard>
            </SettingsGroup>
          )}

          <SettingsGroup icon={<UserIcon className="size-5" />} title="Account">
            <ItemCard>
              <EmailOtpSection hasMultipleAccounts={emailAccounts.length > 1} />
              <ItemSeparator />
              <Item size="sm">
                <ItemContent>
                  <ItemTitle>Beta Features</ItemTitle>
                </ItemContent>
                <ItemActions>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/early-access">Open</Link>
                  </Button>
                </ItemActions>
              </Item>
            </ItemCard>
            <ItemCard>
              <DeleteSection />
            </ItemCard>
          </SettingsGroup>

          <MobileDevicesSettings />
        </SettingsPanel>
        <SettingsPanel active={section === "tools"}>
          {activeEmailAccountId && (
            <SettingsGroup title="Automation">
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline">
                  <Link href={`/${activeEmailAccountId}/automation`}>
                    Rules
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href={`/${activeEmailAccountId}/usage`}>AI usage</Link>
                </Button>
              </div>
            </SettingsGroup>
          )}
          {!env.NEXT_PUBLIC_AI_MODEL_SETTINGS_DISABLED && (
            <SettingsGroup
              icon={<SparklesIcon className="size-5" />}
              title="AI Model"
            >
              <ItemCard className="p-4">
                <ModelSection />
              </ItemCard>
              {user?.isDecisionModelAvailable && (
                <ItemCard>
                  <DecisionModelSection />
                </ItemCard>
              )}
            </SettingsGroup>
          )}

          {(env.NEXT_PUBLIC_WEBHOOK_ACTION_ENABLED !== false ||
            env.NEXT_PUBLIC_EXTERNAL_API_ENABLED) && (
            <SettingsGroup
              icon={<WebhookIcon className="size-5" />}
              title="Developer"
            >
              <ItemCard>
                {env.NEXT_PUBLIC_WEBHOOK_ACTION_ENABLED !== false && (
                  <WebhookSection />
                )}
                {env.NEXT_PUBLIC_WEBHOOK_ACTION_ENABLED !== false &&
                  env.NEXT_PUBLIC_EXTERNAL_API_ENABLED && <ItemSeparator />}
                {env.NEXT_PUBLIC_EXTERNAL_API_ENABLED && (
                  <>
                    <ApiKeysSection />
                    <ItemSeparator />
                    <McpSection />
                  </>
                )}
              </ItemCard>
            </SettingsGroup>
          )}
        </SettingsPanel>
      </div>
    </div>
  );
}

function EmailAccountSettingsCard({
  emailAccount,
  allAccounts,
  expanded,
  onToggle,
}: {
  emailAccount: GetEmailAccountsResponse["emailAccounts"][number];
  allAccounts: GetEmailAccountsResponse["emailAccounts"];
  expanded: boolean;
  onToggle: () => void;
}) {
  const { data: channelsData } = useMessagingChannels(emailAccount.id);

  const connectedProviders = Array.from(
    new Set(
      channelsData?.channels
        .filter((ch) => ch.isConnected)
        .map((ch) => ch.provider) ?? [],
    ),
  );
  const hasUnconnectedProvider = channelsData?.availableProviders?.some(
    (p) => !connectedProviders.includes(p),
  );

  return (
    <ItemCard>
      <div
        role="button"
        tabIndex={0}
        className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left"
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        }}
      >
        <Avatar className="size-8 rounded-full">
          <AvatarImage
            src={emailAccount.image || ""}
            alt={emailAccount.name || emailAccount.email}
          />
          <AvatarFallback className="rounded-full text-xs">
            {emailAccount.name?.charAt(0) || emailAccount.email?.charAt(0)}
          </AvatarFallback>
        </Avatar>
        <span className="flex-1 text-sm font-medium">{emailAccount.email}</span>
        {connectedProviders.map((provider) => (
          <Badge
            key={provider}
            variant="secondary"
            className="gap-1 text-xs font-normal"
          >
            <ProviderIcon provider={provider} className="size-3" />
            {PROVIDER_LABELS[provider] ?? provider}
          </Badge>
        ))}
        {hasUnconnectedProvider && (
          <Link
            href={`/${emailAccount.id}/channels`}
            onClick={(e: MouseEvent<HTMLAnchorElement>) => e.stopPropagation()}
          >
            <Badge
              variant="outline"
              className="gap-1 text-xs font-normal cursor-pointer hover:bg-muted"
            >
              <PlugIcon className="size-3" />
              Connect Apps
            </Badge>
          </Link>
        )}
        <ChevronRightIcon
          className={cn(
            "size-4 text-muted-foreground transition-transform",
            expanded && "rotate-90",
          )}
        />
      </div>

      {expanded && (
        <>
          <SentMessageOpenTrackingSetting emailAccountId={emailAccount.id} />
          <SentWithSignatureSection emailAccountId={emailAccount.id} />
          <OrgAnalyticsConsentSection emailAccountId={emailAccount.id} />
          <ToggleAllRulesSection emailAccountId={emailAccount.id} />
          <RuleImportExportSetting emailAccountId={emailAccount.id} />
          <CopyRulesSection
            emailAccountId={emailAccount.id}
            emailAccountEmail={emailAccount.email}
            allAccounts={allAccounts}
          />
          <CleanupDraftsSection emailAccountId={emailAccount.id} />
          <ResetAnalyticsSection emailAccountId={emailAccount.id} />
        </>
      )}
    </ItemCard>
  );
}

const PROVIDER_LABELS: Record<string, string> = {
  SLACK: "Slack",
  TEAMS: "Teams",
  TELEGRAM: "Telegram",
};

function ProviderIcon({
  provider,
  className,
}: {
  provider: string;
  className?: string;
}) {
  switch (provider) {
    case "SLACK":
      return <MessagesSquareIcon className={className} />;
    case "TEAMS":
      return <MessageCircleIcon className={className} />;
    case "TELEGRAM":
      return <SendIcon className={className} />;
    default:
      return <PlugIcon className={className} />;
  }
}

function SettingsGroup({
  id,
  icon,
  title,
  children,
}: {
  id?: string;
  icon?: React.ReactNode;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="space-y-3">
      {title && (
        <div className="flex items-center gap-2 text-muted-foreground">
          {icon}
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        </div>
      )}
      {children}
    </section>
  );
}

function LinkBrowserSetting() {
  const url = "/api/user/link-browser";
  const { data, mutate } = useSWR<{ choices: string[]; selected: string }>(url);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  if (!data?.choices.length) return null;
  return (
    <div className="px-3 py-2">
      <label className="flex flex-wrap items-center justify-between gap-3 text-sm font-medium">
        Desktop link browser
        <select
          className="h-9 rounded-md border bg-background px-2 text-sm"
          disabled={saving}
          value={data.selected}
          onChange={async (e) => {
            const browser = e.currentTarget.value;
            setSaving(true);
            setError("");
            try {
              const response = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ browser }),
              });
              if (!response.ok) throw new Error();
              await mutate({ ...data, selected: browser }, false);
            } catch {
              setError("Could not save the browser choice.");
            } finally {
              setSaving(false);
            }
          }}
        >
          {data.choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice === "chrome" ? "Google Chrome" : "Microsoft Edge"}
            </option>
          ))}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
