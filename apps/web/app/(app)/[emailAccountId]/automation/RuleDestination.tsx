"use client";

import { ScrollPreload } from "@inboxzero/mail-ui/ScrollPreload";
import { useState } from "react";
import useSWR from "swr";
import { useConversationPages } from "@/hooks/useConversationPages";
import { retargetMailAction } from "@/utils/automation/rule-editor";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { useAccounts } from "@/hooks/useAccounts";
import { workflowsUrl } from "@/hooks/useWorkflows";
import type { AgentsState } from "@/utils/agents/types";
import { usesConversationTarget } from "@/utils/automation/action-catalog";
import {
  actionDomain,
  type Domain,
  type RuleAction,
} from "@/utils/automation/workspace";
import { isMicrosoftProvider } from "@/utils/email/provider-types";
import type { RuleTargetOptions } from "@/app/api/user/automation/targets/route";

export const field = "ui-field block w-full font-normal";
type Option = { id: string; title: string };
type Props = {
  source: Domain;
  action: RuleAction;
  destinationOnly?: boolean;
  caption?: string;
  onChange: (next: RuleAction) => void;
};

export function RuleDestination(props: Props) {
  const { action } = props;
  if (usesConversationTarget(action))
    return <ConversationDestination {...props} />;
  switch (actionDomain(action.kind)) {
    case "mail":
      if (props.source === "mail" && !action.target) return null;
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
  const fixed = source === "mail";
  const from = action.kind === "mail.draft" || action.kind === "mail.send";
  return (
    <OptionField
      label={fixed ? "Fixed mailbox" : from ? "From" : "Mailbox"}
      options={options}
      error={error}
      empty={fixed ? "Use triggering mailbox" : undefined}
      value={action.target}
      onChange={(id) => onChange(retargetMailAction(action, id))}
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
      empty={
        source === tab ? (task ? "Current task" : "Current note") : undefined
      }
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
function ConversationDestination({
  source,
  action,
  onChange,
  destinationOnly,
  caption,
}: Props) {
  const { conversations, preload, isLoading, error } = useConversationPages();
  const options = conversations.filter(
    (item) =>
      !item.readOnly ||
      action.kind === "messages.label" ||
      (action.kind === "contacts.save" && action.fromPrompt),
  );
  const current = !destinationOnly && source === "messages";
  const label = caption ?? (destinationOnly ? "Forward to" : "Conversation");
  const missing =
    action.target && !options.some((item) => item.id === action.target);
  let placeholder = "Choose…";
  if (error) placeholder = "Could not load conversations";
  else if (isLoading || (!options.length && preload.next))
    placeholder = "Loading…";
  else if (!options.length) placeholder = "No destinations available";
  return (
    <div className="min-w-0 space-y-1 text-sm font-medium">
      <span>{label}</span>
      <Select
        value={action.target || (current ? "__current__" : "")}
        required={!current}
        onValueChange={(target) =>
          onChange({
            ...action,
            target: target === "__current__" ? undefined : target,
          })
        }
      >
        <SelectTrigger
          aria-label={label}
          className="h-9 bg-background font-normal"
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent
          align="start"
          className="w-[var(--radix-select-trigger-width)]"
        >
          {current && (
            <SelectItem value="__current__">Current conversation</SelectItem>
          )}
          {missing && action.target && (
            <SelectItem value={action.target} disabled>
              {preload.next || isLoading
                ? "Selected conversation"
                : "Previously selected · unavailable"}
            </SelectItem>
          )}
          {options.map((item) => (
            <SelectItem key={item.id} value={item.id}>
              {item.title} · {item.network} · {item.account}
            </SelectItem>
          ))}
          <ScrollPreload {...preload} eager={!!missing} />
        </SelectContent>
      </Select>
      {!!error && (
        <p role="status" className="text-xs text-muted-foreground">
          Could not refresh conversations.
        </p>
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
