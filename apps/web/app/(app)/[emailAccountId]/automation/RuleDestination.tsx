"use client";

import { useState } from "react";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import { getIntegrationToolSpec } from "@/utils/mcp/tool-specs";
import { Button } from "@/components/ui/button";
import { useAccounts } from "@/hooks/useAccounts";
import { workflowsUrl } from "@/hooks/useWorkflows";
import type { AgentsState } from "@/utils/agents/types";
import type { ConversationPage } from "@/utils/beeper/types";
import {
  canUseCurrentMailbox,
  needsConversation,
} from "@/utils/automation/action-catalog";
import {
  actionDomain,
  type Domain,
  type RuleAction,
} from "@/utils/automation/workspace";
import { isMicrosoftProvider } from "@/utils/email/provider-types";
import type { RuleTargetOptions } from "@/app/api/user/automation/targets/route";

export const field =
  "block w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm font-normal";
type Option = { id: string; title: string };
type Props = {
  source: Domain;
  action: RuleAction;
  onChange: (next: RuleAction) => void;
};

export function RuleDestination(props: Props) {
  const { action } = props;
  if (needsConversation(action.kind))
    return <ConversationDestination {...props} />;
  switch (actionDomain(action.kind)) {
    case "mail":
      return <MailDestination {...props} />;
    case "agents":
      return <AgentDestination {...props} />;
    case "calendars":
      return <EventDestination {...props} />;
    case "tasks":
      return <ItemDestination {...props} tab="tasks" />;
    case "notes":
      return <ItemDestination {...props} tab="notes" />;
  }
}

export function OptionField({
  label,
  options,
  empty,
  value,
  onChange,
  error,
  unavailable,
}: {
  label: string;
  options?: Option[];
  empty?: string;
  value?: string;
  onChange: (id: string) => void;
  error?: unknown;
  unavailable?: string;
}) {
  const missing = value && !options?.some((o) => o.id === value);
  let placeholder = unavailable ?? "No destinations available";
  if (options?.length) placeholder = "Choose…";
  else if (error) placeholder = "Could not load options";
  else if (!options) placeholder = "Loading…";
  return (
    <label className="block min-w-0 space-y-1 text-sm font-medium">
      <span>{label}</span>
      <select
        aria-label={label}
        className={`${field} truncate`}
        required={!empty}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{empty ?? placeholder}</option>
        {missing && (
          <option value={value}>
            {options ? "Previously selected · unavailable" : placeholder}
          </option>
        )}
        {options?.map((o) => (
          <option key={o.id} value={o.id}>
            {o.title}
          </option>
        ))}
      </select>
      {empty && !!error && (
        <span className="block text-xs text-muted-foreground">
          Could not load other destinations.
        </span>
      )}
    </label>
  );
}

function MailDestination({ action, source, onChange }: Props) {
  const { data, error } = useAccounts(true);
  const move = action.kind === "mail.move";
  const options = data?.emailAccounts
    .filter((a) => !move || isMicrosoftProvider(a.account?.provider))
    .map((a) => ({ id: a.id, title: a.email }));
  // A folder, message or integration project is only meaningful in its own account.
  const remoteFields = getIntegrationToolSpec(
    action.integration?.name,
    action.integration?.tool,
  )
    ?.args.filter((arg) => arg.control.type === "remote-select")
    .flatMap((a) => [a.key, a.displayValueKey]);
  const implicit = source === "mail" && canUseCurrentMailbox(action.kind);
  return (
    <OptionField
      label={
        action.kind === "mail.draft" || action.kind === "mail.send"
          ? "From"
          : "Mailbox"
      }
      options={options}
      error={error}
      empty={implicit ? "Current mailbox" : undefined}
      value={action.target}
      onChange={(id) =>
        onChange({
          ...action,
          target: id || undefined,
          messageId: undefined,
          channel: undefined,
          folder: undefined,
          approved: undefined,
          integration: action.integration
            ? {
                ...action.integration,
                args: Object.fromEntries(
                  Object.entries(action.integration.args).filter(
                    ([k]) => !remoteFields?.includes(k),
                  ),
                ),
              }
            : undefined,
        })
      }
    />
  );
}
function AgentDestination({ action, onChange }: Props) {
  const { data, error } = useSWR<AgentsState>("/api/user/agents");
  const options = data?.panels.flatMap((p) =>
    p.chat_id
      ? [{ id: p.chat_id, title: p.chat_title || "Untitled agent" }]
      : [],
  );
  return (
    <OptionField
      label="Agent conversation"
      value={action.target}
      options={options}
      error={error}
      unavailable="Open a conversation in Agents first"
      onChange={(target) =>
        onChange({ ...action, target, approved: undefined })
      }
    />
  );
}
function ItemDestination({
  tab,
  source,
  action,
  onChange,
}: Props & { tab: "tasks" | "notes" }) {
  const { data, error } = useSWR<Option[]>(`${workflowsUrl}?view=${tab}`);
  const task = tab === "tasks";
  return (
    <OptionField
      label={task ? "Task" : "Destination note"}
      value={action.target}
      options={data?.map((i) => ({
        id: i.id,
        title: i.title || (task ? "Untitled task" : "Untitled note"),
      }))}
      error={error}
      empty={task && source === "tasks" ? "Current task" : undefined}
      onChange={(target) =>
        onChange({
          ...action,
          target: target || undefined,
          approved: undefined,
        })
      }
    />
  );
}
function ConversationDestination({ source, action, onChange }: Props) {
  const { data, error, size, setSize, isValidating } =
    useSWRInfinite<ConversationPage>(
      (i, previous: ConversationPage | null) => {
        const url = "/api/user/messages/conversations";
        if (i === 0) return url;
        if (!previous?.hasMore || !previous.cursor) return null;
        return `${url}?cursor=${encodeURIComponent(previous.cursor)}`;
      },
      { revalidateFirstPage: false, revalidateOnFocus: false },
    );
  const options = data?.flatMap((page) =>
    page.items
      .filter(
        (c) =>
          !c.readOnly ||
          action.kind === "messages.label" ||
          action.kind === "contacts.extract",
      )
      .map((c) => ({
        id: c.id,
        title: `${c.title} · ${c.network} · ${c.account}`,
      })),
  );
  const last = data?.at(-1);
  return (
    <div className="min-w-0">
      <OptionField
        label="Conversation"
        value={action.target}
        options={
          options && Array.from(new Map(options.map((o) => [o.id, o])).values())
        }
        error={error}
        empty={source === "messages" ? "Current conversation" : undefined}
        onChange={(target) =>
          onChange({ ...action, target: target || undefined })
        }
      />
      {last?.hasMore && last.cursor && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={isValidating}
          onClick={() => setSize(size + 1)}
        >
          Load more conversations
        </Button>
      )}
    </div>
  );
}
function EventDestination({ source, action, onChange }: Props) {
  const today = new Date();
  const [month, setMonth] = useState(
    action.month ??
      `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`,
  );
  const [year, index] = month.split("-").map(Number);
  const query =
    month &&
    new URLSearchParams({
      type: "events",
      start: new Date(year, index - 1, 1).toISOString(),
      end: new Date(year, index, 1).toISOString(),
    });
  const { data, error } = useSWR<RuleTargetOptions>(
    query ? `/api/user/automation/targets?${query}` : null,
    { revalidateOnFocus: false },
  );
  const options = data?.map((o) => ({
    id: o.id,
    title:
      "start" in o && typeof o.start === "string"
        ? `${new Date(o.start).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })} · ${o.title}`
        : o.title,
  }));
  return (
    <div className="space-y-2">
      <input
        type="month"
        className={field}
        aria-label="Event month"
        value={month}
        onChange={(e) => setMonth(e.target.value)}
      />
      <OptionField
        label="Calendar event"
        options={options}
        error={error}
        value={action.target}
        empty={source === "calendars" ? "Current event" : undefined}
        onChange={(target) =>
          onChange({
            ...action,
            target: target || undefined,
            month: target ? month : undefined,
          })
        }
      />
    </div>
  );
}
