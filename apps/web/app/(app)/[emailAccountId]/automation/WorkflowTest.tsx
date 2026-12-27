"use client";
import { isSyncTrigger } from "@/utils/automation/trigger-logic";
import { hasFilters, triggerGroups } from "@/utils/automation/trigger-logic";
import { TriggerPicker, InboxScopePicker } from "./RulePicker";
import {
  visibleGroups,
  isMailEvent,
  sampleMailEvent,
  filterValueLabel,
} from "@/utils/automation/mail-triggers";
import { timerPlan, timersIn, type TimerSpec } from "@/utils/automation/timers";
import { hasPriority } from "@/utils/automation/rule-priority";
import { ActionName } from "@/components/RuleHelp";
import {
  contactChoices,
  contactKeys,
  type ContactProperties,
} from "@/utils/automation/contact-fields";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { testLocalAutomationAction } from "@/utils/actions/local-automation";
import { getActionErrorMessage } from "@/utils/error";
import { Card } from "@/components/ui/card";
import {
  domainNames,
  filterFields,
  supportsFilter,
  filterOptions,
  expand,
  matchesEvent,
  timerTrigger,
  type Workflow,
  type RuleEvent,
  type Domain,
  type Trigger,
} from "@/utils/automation/workspace";
import {
  boundTrigger,
  highlightTrigger,
  hotkeyTrigger,
  hotkeyFromEvent,
} from "@/utils/automation/activation";
import { matchesDelivery } from "@/utils/automation/mail-delivery-scope";
import { withLabelChoices } from "@/utils/automation/rule-labels";
import { sampleCases, type RulePreview } from "@/utils/automation/sample";
import { field } from "./RuleDestination";

export function WorkflowTest({
  rules,
  linkedTimers,
  enabled,
  syncPaused,
  revision,
  domain,
}: {
  rules: Workflow[];
  linkedTimers: TimerSpec[];
  enabled: boolean;
  syncPaused: boolean;
  revision?: string;
  domain: Domain;
}) {
  const sources = rules.flatMap((rule) =>
    visibleGroups(rule).map((g) => ({
      trigger: g.trigger,
      mailboxId: rule.mailboxId,
    })),
  );
  const options = [...new Set(sources.map((s) => s.trigger))];
  const [preferScoped, setPreferScoped] = useState(true);
  const [selected, setSelected] = useState<Trigger>();
  const [checking, setChecking] = useState(false);
  const [decision, setDecision] = useState<{
    item: string;
    name: string;
    previews?: RulePreview[];
  }>();
  const choice = selected && options.includes(selected) ? selected : options[0];
  const [contact, setContact] = useState<ContactProperties>({});
  const [sample, setSample] = useState({
    title: "",
    sourceText: "",
    text: "",
    email: "",
    network: "",
    sender: "",
    account: "",
    start: "",
    end: "",
    timing: "Timed",
    thread: "New or continuing",
    mailStage: "Live",
    labels: "",
    direction: "Incoming",
    estimate: "",
    timerId: "",
  });
  if (!choice)
    return (
      <p className="text-sm text-muted-foreground">
        No triggers to preview yet.
      </p>
    );
  const scopes = sources.filter((s) => s.trigger === choice);
  const current = scopes.find((s) => s.mailboxId)?.mailboxId;
  const either = !!current && scopes.some((s) => !s.mailboxId);
  const { trigger, item: mail } = sampleMailEvent(
    choice,
    !either || preferScoped ? current : undefined,
  );
  const command = boundTrigger(trigger);
  const paused = isSyncTrigger(trigger) && syncPaused;
  const signature = JSON.stringify([revision, choice, mail, sample, contact]);
  const checked = decision?.item === signature ? decision : undefined;
  const hotkey = hotkeyTrigger(trigger);
  const timers = [...timersIn(rules), ...linkedTimers];
  const mailFields = (["thread", "direction", "mailStage"] as const).filter(
    (field) =>
      supportsFilter(trigger, field) &&
      (field !== "direction" || !mail.direction),
  );
  const contactFields = contactKeys.filter(
    (key) =>
      supportsFilter(trigger, key) &&
      rules.some((r) =>
        triggerGroups(r).some(
          (g) =>
            g.trigger === trigger && g.filters.some((f) => f.field === key),
        ),
      ),
  );
  const item = {
    id: "preview",
    ...sample,
    ...(domain === "contacts" && contact),
    direction:
      mail.direction ??
      (mailFields.includes("direction") ? sample.direction : undefined),
    labels: supportsFilter(trigger, "labels")
      ? sample.labels
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined,
    thread: mailFields.includes("thread") ? sample.thread : undefined,
    mailStage: mailFields.includes("mailStage") ? sample.mailStage : undefined,
    timing: supportsFilter(trigger, "timing") ? sample.timing : "",
    sourceText: command ? sample.sourceText : undefined,
    mailboxId: mail.mailboxId,
    estimatedSeconds: (Number(sample.estimate) || 0) * 60,
  };
  const samples = sampleCases(trigger, item, rules);
  const matches = samples.flatMap(({ binding, item }, sample) =>
    (binding
      ? [binding].filter((r) => matchesEvent(r, trigger, item))
      : rules.filter(
          (r) => !paused && enabled && matchesDelivery(rules, r, trigger, item),
        )
    ).map((rule) => ({ rule, item, sample })),
  );
  const needsPrompt = matches.some(
    ({ rule }) =>
      !!rule.prompt?.trim() || rule.actions.some((a) => a.transform),
  );
  const extraFields = (
    ["sender", "email", "network", "account"] as const
  ).filter((k) => supportsFilter(trigger, k));
  return (
    <section data-slash-ignore="" className="space-y-3">
      <h3 className="font-semibold">Preview · {domainNames[domain]}</h3>
      <Card className="space-y-3 p-4">
        {isMailEvent(choice) && (
          <div className="flex">
            <InboxScopePicker
              value={mail.mailboxId}
              current={current}
              change={(id) => setPreferScoped(!!id)}
              reason={
                either
                  ? undefined
                  : current
                    ? "Preview automations for this inbox."
                    : "Preview automations that check all connected inboxes."
              }
            />
          </div>
        )}
        <TriggerPicker
          label="Sample trigger"
          value={choice}
          options={options}
          onChange={(next) => {
            setSelected(next);
            setSample({ ...sample, text: "", sourceText: "" });
          }}
        />
        {mailFields.map((key) => (
          <select
            key={key}
            className={field}
            aria-label={filterFields[key]}
            value={sample[key]}
            onChange={(e) => setSample({ ...sample, [key]: e.target.value })}
          >
            {filterOptions[key]?.map((choice) => (
              <option key={choice} value={choice}>
                {filterValueLabel(key, choice)}
              </option>
            ))}
          </select>
        ))}
        {contactFields.map((key) => (
          <label key={key} className="block space-y-1 text-sm">
            <span>{filterFields[key]}</span>
            <select
              className={field}
              aria-label={filterFields[key]}
              value={contact[key] ?? ""}
              onChange={(e) =>
                setContact({ ...contact, [key]: e.target.value || undefined })
              }
            >
              <option value="">Unknown</option>
              {contactChoices[key].map((choice) => (
                <option key={choice}>{choice}</option>
              ))}
            </select>
          </label>
        ))}
        {timerTrigger(trigger) && (
          <select
            className={field}
            aria-label="Sample timer"
            value={sample.timerId}
            onChange={(e) => setSample({ ...sample, timerId: e.target.value })}
          >
            <option value="">Choose a timer</option>
            {timers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        {(domain === "tasks" || domain === "calendars") && (
          <select
            className={field}
            aria-label="Date or time type"
            value={sample.timing}
            onChange={(e) => setSample({ ...sample, timing: e.target.value })}
          >
            <option>Timed</option>
            <option>All day</option>
          </select>
        )}
        {(domain === "tasks" || domain === "calendars") && (
          <div className="flex flex-wrap gap-2">
            <label className="text-sm">
              {domain === "tasks" ? "Deadline" : "Start"}
              <input
                type="datetime-local"
                className={field}
                value={sample.start}
                onChange={(e) =>
                  setSample({ ...sample, start: e.target.value })
                }
              />
            </label>
            {domain === "tasks" ? (
              <label className="text-sm">
                Estimated work (minutes)
                <input
                  type="number"
                  min="0"
                  className={field}
                  value={sample.estimate}
                  onChange={(e) =>
                    setSample({ ...sample, estimate: e.target.value })
                  }
                />
              </label>
            ) : (
              <label className="text-sm">
                End
                <input
                  type="datetime-local"
                  className={field}
                  value={sample.end}
                  onChange={(e) =>
                    setSample({ ...sample, end: e.target.value })
                  }
                />
              </label>
            )}
          </div>
        )}
        {trigger !== "agents.run" &&
          (!command || rules.some((r) => hasFilters(r, trigger))) && (
            <input
              className={field}
              placeholder="Title"
              aria-label="Sample title"
              value={sample.title}
              onChange={(e) => setSample({ ...sample, title: e.target.value })}
            />
          )}
        {trigger === "agents.run" ? null : hotkey ? (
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
              highlightTrigger(trigger)
                ? "Paste the highlighted text"
                : trigger === "all.slash"
                  ? "/Ask the assistant something"
                  : command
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
        {command && (
          <textarea
            className={field}
            aria-label="Sample context"
            placeholder={
              domain === "messages" ? "Sample conversation" : "Sample content"
            }
            value={sample.sourceText}
            maxLength={16_000}
            onChange={(e) =>
              setSample({ ...sample, sourceText: e.target.value })
            }
          />
        )}
        {supportsFilter(trigger, "labels") &&
          rules.some((r) =>
            triggerGroups(r).some(
              (g) =>
                g.trigger === trigger &&
                g.filters.some((f) => f.field === "labels"),
            ),
          ) && (
            <textarea
              aria-label="Sample labels"
              rows={2}
              className={field}
              placeholder="Labels, one per line"
              value={sample.labels}
              onChange={(e) => setSample({ ...sample, labels: e.target.value })}
            />
          )}
        {extraFields.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm">More fields</summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {extraFields.map((k) => (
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
        {matches.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              loading={checking}
              disabled={
                checking ||
                (needsPrompt &&
                  trigger !== "agents.run" &&
                  !(
                    sample.text.trim() ||
                    sample.title.trim() ||
                    sample.timerId ||
                    contactFields.some((key) => contact[key]) ||
                    sample.start ||
                    extraFields.some((k) => sample[k].trim())
                  ))
              }
              onClick={async () => {
                setChecking(true);
                try {
                  const result = await testLocalAutomationAction({
                    revision,
                    trigger,
                    item,
                  });
                  if (!result?.data)
                    throw new Error(getActionErrorMessage(result ?? {}));
                  setDecision({
                    item: signature,
                    name: result.data.ruleName,
                    previews: result.data.previews,
                  });
                } catch (error) {
                  setDecision({
                    item: signature,
                    name:
                      error instanceof Error
                        ? error.message
                        : "Could not test this prompt.",
                  });
                } finally {
                  setChecking(false);
                }
              }}
            >
              {needsPrompt ? "Test with AI" : "Test automations"}
            </Button>
            <span className="text-sm text-muted-foreground" role="status">
              {checked?.previews
                ? "Preview ready"
                : checked?.name ||
                  (needsPrompt
                    ? "Uses your selected AI and sample content. No actions run."
                    : "Preview only. No actions run.")}
            </span>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {paused
              ? "Sync automations paused"
              : "Preview only. No actions run or AI credits used."}
          </p>
        )}
        {matches.length ? (
          matches.map(({ rule, item, sample }) => {
            const previews = checked?.previews?.filter(
              (row) => row.ruleId === rule.id && row.sample === sample,
            );
            return (
              <div
                key={`${rule.id}-${sample}`}
                className="min-w-0 border-t pt-2 text-sm [overflow-wrap:anywhere]"
              >
                <b>{rule.name}</b>
                {(previews || needsPrompt || hasPriority(rule)) && (
                  <span className="ml-2 text-xs text-muted-foreground">
                    {previews
                      ? previews.length
                        ? "Matched"
                        : "Skipped"
                      : "Awaiting test"}
                  </span>
                )}
                {trigger === "notes.checklist" && (
                  <div className="text-muted-foreground">{item.text}</div>
                )}
                {withLabelChoices(rule).actions.map((a, i) => {
                  const row = previews?.find((p) => p.index === i);
                  if (previews && !row) return null;
                  const title =
                    row?.title ??
                    (a.title && !previews && sampleTitle(a.title, item));
                  return (
                    <div key={i} className="mt-1">
                      <ActionName action={a} source={domain} rule={rule} />
                      {a.timer && (
                        <TimerPreview
                          plan={timerPlan(a.timer, item, Date.now())}
                          listeners={rules
                            .filter(
                              (r) => r.enabled && r.timerId === a.timer?.id,
                            )
                            .map((r) => r.name)}
                        />
                      )}
                      {title && ` · ${title}`}
                      {a.minutes ? ` · ${a.minutes} min` : ""}
                      {row?.needsResult && (
                        <p className="text-muted-foreground">
                          Needs a live action result
                        </p>
                      )}
                      {row?.output && (
                        <p className="mt-1 whitespace-pre-wrap rounded-md bg-muted px-3 py-2">
                          {row.output}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })
        ) : (
          <p className="text-sm">No matching automations</p>
        )}
      </Card>
    </section>
  );
}

// A source-only preview has no generated fields or live operation results.
function sampleTitle(template: string, item: RuleEvent) {
  try {
    return expand(template, item);
  } catch {
    return;
  }
}

function TimerPreview({
  plan,
  listeners,
}: {
  plan: ReturnType<typeof timerPlan>;
  listeners: string[];
}) {
  return (
    <span className="block text-muted-foreground">
      {plan.status === "missing"
        ? "Choose a reference time"
        : plan.status === "late"
          ? "Skipped because the time has passed"
          : new Date(plan.at).toLocaleString()}{" "}
      · {listeners.join(", ") || "No enabled listener"}
    </span>
  );
}
