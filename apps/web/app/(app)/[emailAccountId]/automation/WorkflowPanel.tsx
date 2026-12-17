"use client";
import { actionSummary } from "@/utils/automation/rule-editor";
import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { SettingCard } from "@/components/SettingCard";
import { useWorkflowHistory } from "@/hooks/useWorkflows";
import {
  domainNames,
  expand,
  matchesFilters,
  triggers,
  type Workflow,
  type Domain,
  type Trigger,
} from "@/utils/automation/workspace";
import {
  boundTrigger,
  hotkeyTrigger,
  matchTextRule,
  matchHotkeyRule,
  hotkeyFromEvent,
} from "@/utils/automation/activation";
import { uncheckedItems } from "@/utils/automation/checklist";
import { RuleList } from "./RuleList";
import { useRuleBook } from "./useRuleBook";
import { field } from "./RuleDestination";
import type { AutomationTab } from "./AutomationTabs";

export function WorkflowPanel({
  domain,
  tab,
  onHistory,
}: {
  domain: Domain;
  tab: AutomationTab;
  onHistory?: (name: string) => void;
}) {
  const book = useRuleBook(domain, tab);
  if (tab === "history") return <WorkflowHistory domain={domain} />;
  if (book.error)
    return (
      <>
        <p className="text-sm text-muted-foreground" role="alert">
          Could not load {domainNames[domain]} workspace rules.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => book.retry()}
          >
            Retry
          </button>
        </p>
        {domain === "mail" && tab === "rules" && (
          <RuleList domain={domain} book={book} />
        )}
      </>
    );
  if (book.loading || !book.config)
    return <p className="text-sm text-muted-foreground">Loading rules…</p>;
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
              aria-label="Enable event rules"
              checked={book.config.enabled}
              disabled={book.busy}
              onCheckedChange={book.toggle}
            />
          }
        />
      </div>
    );
  if (tab === "test")
    return (
      <WorkflowTest
        rules={book.rules}
        domain={domain}
        enabled={book.config.enabled}
      />
    );
  return <RuleList domain={domain} book={book} onHistory={onHistory} />;
}

function WorkflowHistory({ domain }: { domain: Domain }) {
  const { data, error } = useWorkflowHistory(domain);
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Rule activity</h3>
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
            <span>{actionSummary({ kind: run.action })}</span>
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
function WorkflowTest({
  rules,
  enabled,
  domain,
}: {
  rules: Workflow[];
  enabled: boolean;
  domain: Domain;
}) {
  const options = [...new Set(rules.map((r) => r.trigger))];
  const [selected, setSelected] = useState<Trigger>();
  const trigger = selected ?? options[0];
  const [sample, setSample] = useState({
    title: "",
    text: "",
    email: "",
    network: "",
    sender: "",
    account: "",
    start: "",
    end: "",
  });
  if (!trigger)
    return (
      <p className="text-sm text-muted-foreground">
        No triggers to preview yet.
      </p>
    );
  const command = boundTrigger(trigger);
  const hotkey = hotkeyTrigger(trigger);
  const item = { id: "preview", ...sample };
  const shortcut = hotkey ? matchHotkeyRule(sample.text, rules) : undefined;
  const match = shortcut
    ? { rule: shortcut, argument: "" }
    : command && !hotkey
      ? matchTextRule(sample.text, rules)
      : null;
  const samples =
    trigger === "notes.checklist"
      ? uncheckedItems(sample.text).map((text) => ({ ...item, text }))
      : [item];
  const matches = command
    ? match?.rule.enabled
      ? [{ rule: match.rule, item: { ...item, text: match.argument } }]
      : []
    : samples.flatMap((item) =>
        rules
          .filter(
            (r) =>
              (enabled || r.trigger === "agents.run") &&
              r.enabled &&
              r.trigger === trigger &&
              matchesFilters(r, item),
          )
          .map((rule) => ({ rule, item })),
      );
  return (
    <section data-slash-ignore="" className="space-y-3">
      <h3 className="font-semibold">Preview · {domainNames[domain]}</h3>
      <Card className="space-y-3 p-4">
        <select
          className={field}
          aria-label="Sample trigger"
          value={trigger}
          onChange={(e) => {
            setSelected(e.target.value as Trigger);
            setSample({ ...sample, text: "" });
          }}
        >
          {options.map((t) => (
            <option key={t} value={t}>
              {triggers[t]}
            </option>
          ))}
        </select>
        {!command && (
          <input
            className={field}
            placeholder="Title"
            aria-label="Sample title"
            value={sample.title}
            onChange={(e) => setSample({ ...sample, title: e.target.value })}
          />
        )}
        {hotkey ? (
          <input
            className={field}
            data-rule-recorder=""
            aria-label="Sample hotkey"
            placeholder="Press a shortcut"
            value={sample.text}
            readOnly
            onKeyDown={(e) => {
              if (e.key === "Tab" || e.key === "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              setSample({ ...sample, text: hotkeyFromEvent(e.nativeEvent) });
            }}
          />
        ) : (
          <textarea
            className={field}
            placeholder={
              command
                ? "Type a trigger"
                : trigger === "notes.checklist"
                  ? "- [ ] Send the meeting summary"
                  : "Sample text"
            }
            aria-label="Sample text"
            value={sample.text}
            onChange={(e) => setSample({ ...sample, text: e.target.value })}
          />
        )}
        {!command && (
          <details>
            <summary className="cursor-pointer text-sm">More fields</summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(
                [
                  "sender",
                  "email",
                  "network",
                  "account",
                  "start",
                  "end",
                ] as const
              ).map((k) => (
                <input
                  key={k}
                  className={field}
                  placeholder={k}
                  aria-label={k}
                  value={sample[k]}
                  onChange={(e) =>
                    setSample({ ...sample, [k]: e.target.value })
                  }
                />
              ))}
            </div>
          </details>
        )}
        <p className="text-sm text-muted-foreground">
          Preview only. No actions run or AI credits used.
        </p>
        {matches.length ? (
          matches.map(({ rule, item }, index) => (
            <div key={`${rule.id}-${index}`} className="border-t pt-2 text-sm">
              <b>{rule.name}</b>
              {rule.prompt && (
                <span className="ml-2 text-xs text-muted-foreground">
                  AI prompt pending
                </span>
              )}
              {rule.actions.map((a, i) => (
                <p key={i}>
                  {actionSummary(a)} {a.title && ` · ${expand(a.title, item)}`}{" "}
                  {a.minutes ? ` · ${a.minutes} min` : ""}
                </p>
              ))}
            </div>
          ))
        ) : (
          <p className="text-sm">No matching rules</p>
        )}
      </Card>
    </section>
  );
}
