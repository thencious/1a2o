"use client";
import { actionMailbox } from "@/utils/automation/mail-triggers";
import { useState } from "react";
import useSWR from "swr";
import { useDebounceValue } from "usehooks-ts";
import { useMessagingChannels } from "@/hooks/useMessagingChannels";
import { useIntegrationArgOptions } from "@/hooks/useIntegrationArgOptions";
import { getConnectedRuleNotificationChannels } from "@/utils/messaging/routes";
import type { RuleTargetOptions } from "@/app/api/user/automation/targets/route";
import {
  mailFields,
  needsApproval,
  needsEmail,
  type MailOperation,
} from "@/utils/automation/action-catalog";
import {
  actionNames,
  type RuleAction,
  type Domain,
} from "@/utils/automation/workspace";
import {
  getIntegrationToolSpec,
  type IntegrationArgSpec,
} from "@/utils/mcp/tool-specs";
import { ActionName } from "@/components/RuleHelp";
import { RuleDestination, OptionField, field } from "./RuleDestination";

type Props = {
  source: Domain;
  mailboxId?: string;
  kind: MailOperation;
  action: RuleAction;
  onChange: (action: RuleAction) => void;
};
type Change = (fields: Partial<RuleAction>) => void;

export function MailActionFields({
  source,
  kind,
  action,
  mailboxId,
  onChange,
}: Props) {
  const change: Change = (patch) =>
    onChange({ ...action, approved: undefined, ...patch });
  const target = action.target;
  const mailbox = actionMailbox(source, action, mailboxId);
  const { body, channel, recipient } = mailFields(kind);
  const input = (
    key: "recipient" | "title" | "cc" | "bcc" | "url",
    label: string,
    required = false,
  ) => (
    <label className="block space-y-1 text-sm font-medium">
      {label}
      <input
        type={key === "url" ? "url" : "text"}
        className={field}
        required={required}
        value={action[key] ?? ""}
        placeholder={
          key === "recipient"
            ? "name@example.com or {email}"
            : key === "url"
              ? "https://…"
              : undefined
        }
        maxLength={key === "recipient" ? 320 : key === "title" ? 500 : 2000}
        onChange={(e) => change({ [key]: e.target.value })}
      />
    </label>
  );
  return (
    <div className="min-w-0 space-y-3">
      <RuleDestination source={source} action={action} onChange={onChange} />
      {needsEmail(kind) && target && (
        <EmailDestination
          key={target}
          account={target}
          value={action.messageId}
          change={change}
        />
      )}
      {source === "mail" && !mailbox && (channel || kind === "mail.move") && (
        <p className="text-sm text-muted-foreground">
          Choose one inbox in Trigger to see its{" "}
          {channel ? "chat channels" : "folders"}.
        </p>
      )}
      {kind === "mail.move" && mailbox && (
        <FolderDestination
          account={mailbox}
          value={action.folder}
          change={change}
        />
      )}
      {channel && mailbox && (
        <ChannelDestination
          account={mailbox}
          value={action.channel}
          change={change}
        />
      )}
      {recipient && input("recipient", "To", true)}
      {(body || kind === "mail.forward") && kind !== "mail.chatDraft" && (
        <details
          className="text-sm"
          open={!!(action.cc || action.bcc) || undefined}
        >
          <summary className="cursor-pointer text-muted-foreground">
            Cc / Bcc
          </summary>
          <div className="mt-2 grid min-w-0 gap-3 sm:grid-cols-2 sm:items-end">
            {input("cc", "Cc")}
            {input("bcc", "Bcc")}
          </div>
        </details>
      )}
      {kind === "mail.send" && input("title", "Subject", true)}
      {kind === "mail.draftReply" && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!action.threadDraft}
            onChange={(event) =>
              change({
                threadDraft: event.target.checked || undefined,
                text: event.target.checked ? undefined : "{text}",
              })
            }
          />
          Draft from the email thread
        </label>
      )}
      {(body || kind === "mail.forward") && !action.threadDraft && (
        <label className="block space-y-1 text-sm font-medium">
          {kind === "mail.forward" ? "Optional note" : "Message"}
          <textarea
            className={`${field} resize-y`}
            rows={3}
            maxLength={8000}
            value={action.text ?? ""}
            required={body}
            onChange={(e) => change({ text: e.target.value })}
          />
        </label>
      )}
      {kind === "mail.webhook" && input("url", "Webhook URL", true)}
      {kind === "mail.integration" && action.integration && (
        <IntegrationFields
          account={mailbox}
          integration={action.integration}
          change={change}
        />
      )}
      {needsApproval(kind) && (
        <ActionName action={action} label={actionNames[kind]} className="gap-2">
          <label className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300">
            <input
              type="checkbox"
              className="mt-1 shrink-0"
              required
              checked={!!action.approved}
              onChange={(e) => change({ approved: e.target.checked })}
            />
            {kind === "mail.delete"
              ? "Move the selected email thread to Trash when this automation runs."
              : kind === "mail.webhook"
                ? "Send the triggering item’s details to this URL when this automation runs."
                : `Allow “${actionNames[kind]}” to run immediately for this destination.`}
          </label>
        </ActionName>
      )}
    </div>
  );
}

export function useMailTargetOptions(
  account: string | undefined,
  type: "mail" | "labels" | "folders",
  search?: string,
  selected?: string,
) {
  const params = new URLSearchParams({ type, account: account ?? "" });
  if (search) params.set("search", search);
  if (selected) params.set("selected", selected);
  return useSWR<RuleTargetOptions>(
    account ? `/api/user/automation/targets?${params}` : null,
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
}
type OptionProps = { account: string; value?: string; change: Change };
function EmailDestination({ account, value, change }: OptionProps) {
  const [query, setQuery] = useState("");
  const [search] = useDebounceValue(query.trim(), 350);
  const [savedId] = useState(value);
  const { data, error } = useMailTargetOptions(
    account,
    "mail",
    search,
    savedId,
  );
  return (
    <div className="space-y-1.5">
      <input
        type="search"
        className={field}
        maxLength={250}
        value={query}
        placeholder="Search by subject or sender"
        aria-label="Search for an email"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
      />
      <OptionField
        label="Email"
        value={value}
        error={error}
        options={data}
        unavailable="No matching emails"
        onChange={(messageId) => change({ messageId: messageId || undefined })}
      />
    </div>
  );
}
function FolderDestination({ account, value, change }: OptionProps) {
  const { data, error } = useMailTargetOptions(account, "folders");
  return (
    <OptionField
      label="Folder"
      options={data}
      error={error}
      value={value}
      onChange={(folder) => change({ folder })}
    />
  );
}
function ChannelDestination({ account, value, change }: OptionProps) {
  const { data, error } = useMessagingChannels(account);
  const options =
    data &&
    getConnectedRuleNotificationChannels(data.channels).map((c) => ({
      id: c.id,
      title: [c.provider, c.teamName].filter(Boolean).join(" · "),
    }));
  return (
    <OptionField
      label="Chat channel"
      options={options}
      error={error}
      value={value}
      unavailable="Connect a notification channel first"
      onChange={(channel) => change({ channel })}
    />
  );
}
type Integration = NonNullable<RuleAction["integration"]>;
function IntegrationFields({
  account,
  integration,
  change,
}: {
  account?: string;
  integration: Integration;
  change: Change;
}) {
  const spec = getIntegrationToolSpec(integration.name, integration.tool);
  if (!spec) return null;
  return spec.args.map((arg) => (
    <IntegrationField
      key={arg.key}
      arg={arg}
      account={account}
      integration={integration}
      change={(value) =>
        change({
          integration: {
            ...integration,
            args: { ...integration.args, [arg.key]: value },
          },
        })
      }
    />
  ));
}
function IntegrationField({
  arg,
  account,
  integration,
  change,
}: {
  arg: IntegrationArgSpec;
  account?: string;
  integration: Integration;
  change: (value: string) => void;
}) {
  const { control } = arg;
  const { data } = useIntegrationArgOptions({
    integration: integration.name,
    tool: integration.tool,
    argKey: arg.key,
    enabled: control.type === "remote-select" && !!account,
    emailAccountId: account,
  });
  const value = integration.args[arg.key] ?? "";
  if (control.type === "text")
    return (
      <label className="block space-y-1 text-sm font-medium">
        {arg.label}
        <input
          className={field}
          required={arg.required}
          value={value}
          maxLength={4000}
          onChange={(e) => change(e.target.value)}
        />
      </label>
    );
  const available =
    control.type === "select"
      ? control.options.filter((o) => o.value !== arg.aiValue)
      : [...(control.fallbackOptions ?? []), ...(data?.options ?? [])];
  const options = Array.from(
    new Map(
      available.map((o) => [o.value, { id: o.value, title: o.label }]),
    ).values(),
  );
  return (
    <OptionField
      label={arg.label}
      value={value}
      options={options}
      onChange={change}
    />
  );
}
