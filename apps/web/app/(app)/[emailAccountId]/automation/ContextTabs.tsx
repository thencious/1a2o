"use client";
import { Plus, X } from "lucide-react";
import { useAccounts } from "@/hooks/useAccounts";
import { RuleHelp } from "@/components/RuleHelp";
import { tabPreviewSize } from "@/utils/automation/prompt-scope";
import {
  type ContextTab,
  type Domain,
  type TabDomain,
  type LinkedTab,
  calendarContextDays,
  contextDomain,
  domains,
  domainNames,
} from "@/utils/automation/workspace";
import { ContextCount, control } from "./ContextCount";
import { ContextFilters, emptyFilter } from "./ContextFilters";

const units = {
  mail: "emails",
  messages: "messages",
  calendars: "events",
  notes: "notes",
  tasks: "tasks",
  agents: "turns",
  contacts: "contacts",
} satisfies Record<TabDomain, string>;

export function ContextTabs({
  value = [],
  included,
  actionSource,
  onChange,
}: {
  value?: ContextTab[];
  included?: Domain;
  actionSource?: Domain;
  onChange: (context: ContextTab[]) => void;
}) {
  const selected = value.map(contextDomain);
  const replace = (tab: Domain, next?: LinkedTab) =>
    onChange(
      value.flatMap<ContextTab>((v) =>
        contextDomain(v) === tab ? (next ? [next] : []) : [v],
      ),
    );
  const pick = (tab: TabDomain): LinkedTab => ({ tab, limit: tabPreviewSize });
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">
        <RuleHelp
          label="Include context from"
          detail="Each linked tab supplies the full text of its most recent matching items to the selected AI. Filters run before the count. Use {sender}, {email} or {title} to match a value from the trigger. A missing value cannot match."
        />
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {domains.map((d) => {
          const active = included === d || selected.includes(d);
          return (
            <button
              type="button"
              key={d}
              className="rounded-lg border px-2 py-1 text-xs text-muted-foreground aria-pressed:border-foreground/50 aria-pressed:bg-muted aria-pressed:text-foreground"
              aria-pressed={active}
              disabled={d === included}
              title={
                d === included
                  ? "Already included in this tab’s context"
                  : undefined
              }
              onClick={() =>
                active ? replace(d) : onChange([...value, pick(d)])
              }
            >
              {domainNames[d]}
            </button>
          );
        })}
      </div>
      {value.map((link) => {
        const tab = contextDomain(link);
        if (tab === included) return null;
        const name = domainNames[tab];
        const update = (next: LinkedTab) => replace(tab, next);
        return (
          <fieldset
            key={tab}
            aria-label={`${name} context`}
            className="min-w-0 space-y-2 rounded-lg border border-border p-2 sm:p-2.5 dark:border-white/15"
          >
            <div className="flex min-w-0 items-start gap-1.5">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-2 sm:gap-x-3">
                <span className="text-sm font-medium">{name}</span>
                {typeof link === "string" ? (
                  <>
                    <span className="text-xs text-muted-foreground">
                      {tab === actionSource
                        ? "Trigger item or previews"
                        : "Previews only"}
                    </span>
                    <button
                      type="button"
                      className="text-xs underline underline-offset-2"
                      onClick={() => update(pick(tab))}
                    >
                      Use full content
                    </button>
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground max-sm:text-xs">
                      Most recent
                      <ContextCount
                        label={`${name} count`}
                        unit={units[tab]}
                        value={link.limit}
                        change={(limit) => update({ ...link, limit })}
                      />
                    </div>
                    {tab === "mail" && (
                      <LinkedMailbox
                        value={link.mailboxId}
                        change={(mailboxId) => update({ ...link, mailboxId })}
                      />
                    )}
                    {!link.filters?.length && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label={`Add ${name} filter`}
                        onClick={() =>
                          update({ ...link, filters: [emptyFilter()] })
                        }
                      >
                        <Plus aria-hidden="true" className="size-3.5" />
                        Filter
                      </button>
                    )}
                  </>
                )}
              </div>
              <button
                type="button"
                aria-label={`Remove ${name} context`}
                className="mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => replace(tab)}
              >
                <X className="size-4" />
              </button>
            </div>
            {typeof link !== "string" && tab === "calendars" && (
              <EventDates
                value={link.calendarDays ?? calendarContextDays}
                change={(calendarDays) => update({ ...link, calendarDays })}
              />
            )}
            {typeof link !== "string" && !!link.filters?.length && (
              <ContextFilters
                tab={tab}
                filters={link.filters}
                change={(filters) =>
                  update({
                    ...link,
                    filters: filters.length ? filters : undefined,
                  })
                }
              />
            )}
          </fieldset>
        );
      })}
    </fieldset>
  );
}

function EventDates({
  value,
  change,
}: {
  value: typeof calendarContextDays;
  change: (days: typeof calendarContextDays) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm max-sm:text-xs">
      <RuleHelp
        label="Event dates"
        detail="Include events overlapping today and the days you choose on either side. The most recently updated matching events come first."
      />
      <ContextCount
        label="Days back"
        unit="days"
        min={0}
        suffix="back"
        value={value.past}
        change={(past) => change({ ...value, past })}
      />
      <ContextCount
        label="Days ahead"
        unit="days"
        min={0}
        suffix="ahead"
        value={value.ahead}
        change={(ahead) => change({ ...value, ahead })}
      />
    </div>
  );
}

function LinkedMailbox({
  value,
  change,
}: {
  value?: string;
  change: (id?: string) => void;
}) {
  const { data } = useAccounts(true);
  const accounts = data?.emailAccounts ?? [];
  return (
    <select
      aria-label="Context mailbox"
      className={`${control} flex-1 basis-44 truncate sm:max-w-64 pl-2.5 pr-7`}
      value={value ?? ""}
      onChange={(e) => change(e.target.value || undefined)}
    >
      <option value="">All inboxes</option>
      {value && !accounts.some((a) => a.id === value) && (
        <option value={value}>Selected inbox unavailable</option>
      )}
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.email}
        </option>
      ))}
    </select>
  );
}
