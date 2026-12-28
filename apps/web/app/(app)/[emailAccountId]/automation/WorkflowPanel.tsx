"use client";
import { ActionName } from "@/components/RuleHelp";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { SettingCard } from "@/components/SettingCard";
import { useWorkflowHistory } from "@/hooks/useWorkflows";
import { domainNames, type Domain } from "@/utils/automation/workspace";
import { RuleList } from "./RuleList";
import { useRuleBook, type RuleEditorState } from "./useRuleBook";
import { WorkflowTest } from "./WorkflowTest";
import type { AutomationTab } from "./AutomationTabs";

export function WorkflowPanel({
  domain,
  tab,
  editor,
  onHistory,
}: {
  domain: Domain;
  tab: AutomationTab;
  editor: RuleEditorState;
  onHistory?: (name: string) => void;
}) {
  const book = useRuleBook(domain, tab, editor);
  if (tab === "history") return <WorkflowHistory domain={domain} />;
  if (book.error)
    return (
      <p className="text-sm text-muted-foreground" role="alert">
        Could not load {domainNames[domain]} automations.{" "}
        <button
          type="button"
          className="underline"
          onClick={() => book.retry()}
        >
          Retry
        </button>
      </p>
    );
  if (book.loading || !book.config)
    return (
      <p className="text-sm text-muted-foreground">Loading automations…</p>
    );
  if (tab === "settings")
    return (
      <div className="space-y-2">
        {book.failure && (
          <p
            role="alert"
            className="text-sm text-destructive dark:text-rose-400"
          >
            {book.failure}
          </p>
        )}
        <SettingCard
          title="Automatic event actions"
          description={
            "Run workflows for new activity in " +
            domainNames[domain] +
            ". Typed triggers and hotkeys stay available."
          }
          right={
            <Switch
              aria-label="Enable event automations"
              checked={book.config.enabled}
              disabled={book.busy}
              onCheckedChange={book.toggle}
            />
          }
        />
        {(domain === "messages" || domain === "calendars") && (
          <SettingCard
            title="Sync automations"
            description={
              domain === "messages"
                ? "Check new messages and keep conversation labels up to date. Each automation can have its own cooldown."
                : "Check calendar entries when they sync."
            }
            right={
              <Switch
                aria-label="Enable sync automations"
                checked={!book.paused}
                disabled={book.busy || !book.config.enabled}
                onCheckedChange={book.toggleSync}
              />
            }
          />
        )}
      </div>
    );
  if (tab === "test")
    return (
      <WorkflowTest
        rules={book.rules}
        linkedTimers={[...(book.config.mailboxTimers ?? [])]}
        domain={domain}
        enabled={book.config.enabled}
        syncPaused={book.paused}
        revision={book.config.revision}
        key={JSON.stringify([
          domain,
          book.emailAccountId,
          book.config.revision,
        ])}
      />
    );
  return <RuleList domain={domain} book={book} onHistory={onHistory} />;
}

function WorkflowHistory({ domain }: { domain: Domain }) {
  const { data, error } = useWorkflowHistory(domain);
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Automation activity</h3>
      <Card className="divide-y">
        {data?.map((run) => (
          <div
            className="flex flex-wrap items-center gap-3 p-3 text-sm"
            key={run.id}
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium">{run.name}</p>
              <p className="truncate text-muted-foreground">{run.title}</p>
            </div>
            <ActionName action={{ kind: run.action }} />
            <span
              className={
                run.status === "failed"
                  ? "text-destructive dark:text-rose-400"
                  : "text-muted-foreground"
              }
            >
              {run.detail ?? run.status}
            </span>
            <time className="text-xs text-muted-foreground">
              {new Date(run.at).toLocaleString()}
            </time>
          </div>
        ))}
        {!data?.length && (
          <p className="p-4 text-sm text-muted-foreground">
            {error
              ? "Could not load history."
              : data
                ? "No activity yet."
                : "Loading…"}
          </p>
        )}
      </Card>
    </section>
  );
}
