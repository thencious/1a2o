"use client";
import { Plus, X } from "lucide-react";
import useSWR from "swr";
import type { AgentsState } from "@/utils/agents/types";
import type { Domain } from "@/utils/automation/workspace";
import { workflowsUrl } from "@/hooks/useWorkflows";
import { OptionField, RuleDestination } from "./RuleDestination";

export function GroupParameter({
  source,
  contacts,
  value,
  onChange,
}: {
  source: Domain;
  contacts: boolean;
  value: unknown;
  onChange: (value: string[]) => void;
}) {
  const { data, error } = useSWR<{ id: string; title: string }[]>(
    contacts ? `${workflowsUrl}?view=contacts` : null,
  );
  const items =
    Array.isArray(value) && value.length >= 2 ? (value as string[]) : ["", ""];
  const current = contacts ? "{itemId}" : "{chatId}";
  const noun = contacts ? "Contact" : "Conversation";
  return (
    <div className="min-w-0 space-y-2">
      {items.map((id, index) => {
        const label = `${noun} ${index + 1}`;
        const useCurrent =
          index === 0 && source === (contacts ? "contacts" : "messages");
        const set = (next?: string) =>
          onChange(
            items.map((item, i) =>
              i === index ? next || (useCurrent ? current : "") : item,
            ),
          );
        return (
          <div key={index} className="flex min-w-0 items-end gap-1">
            <div className="min-w-0 flex-1">
              {contacts ? (
                <OptionField
                  label={label}
                  error={error}
                  value={id === current ? "" : id}
                  empty={useCurrent ? "Current contact" : undefined}
                  options={data?.filter(
                    (o) => o.id === id || !items.includes(o.id),
                  )}
                  onChange={set}
                />
              ) : (
                <RuleDestination
                  caption={label}
                  source={source}
                  destinationOnly={!useCurrent}
                  action={{
                    kind: "messages.label",
                    target: id === current ? undefined : id,
                  }}
                  onChange={(action) => set(action.target)}
                />
              )}
            </div>
            {items.length > 2 && (
              <button
                type="button"
                className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={`Remove ${label}`}
                onClick={() => onChange(items.filter((_, i) => i !== index))}
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        );
      })}
      {items.length < 20 && (
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-muted"
          onClick={() => onChange([...items, ""])}
        >
          <Plus className="size-4" />
          Add {noun.toLowerCase()}
        </button>
      )}
    </div>
  );
}

export function AgentParameter({
  field,
  value,
  onChange,
}: {
  field: "id" | "taskId" | "threadId";
  value: unknown;
  onChange: (value: string | undefined) => void;
}) {
  const { data, error } = useSWR<AgentsState>("/api/user/agents");
  const scheduled = field === "taskId";
  const options = scheduled
    ? data?.tasks.map((t) => ({
        id: t.id,
        title: [t.chat_title || "Agent", t.message?.slice(0, 90)]
          .filter(Boolean)
          .join(" · "),
      }))
    : data?.panels.flatMap((p) => {
        const id = field === "id" ? p.id : p.chat_id;
        return id ? [{ id, title: p.chat_title || "Untitled agent" }] : [];
      });
  return (
    <OptionField
      label={
        scheduled
          ? "Scheduled prompt"
          : field === "id"
            ? "Agent panel"
            : "Agent conversation"
      }
      options={options}
      error={error}
      empty="No selection"
      value={typeof value === "string" ? value : undefined}
      onChange={(next) => onChange(next || undefined)}
    />
  );
}
