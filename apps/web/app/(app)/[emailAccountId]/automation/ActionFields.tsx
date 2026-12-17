"use client";
import { RuleDestination, field } from "./RuleDestination";
import { RuleLabel } from "./RuleLabel";
import { MailActionFields } from "./MailActionFields";
import {
  isMailOperation,
  taskPolicyKey,
} from "@/utils/automation/action-catalog";
import { Button } from "@/components/ui/button";
import {
  domainNames,
  domains,
  newAction,
  type Domain,
  type RuleAction,
} from "@/utils/automation/workspace";

type Props = {
  source: Domain;
  promptAbove?: boolean;
  action: RuleAction;
  onChange: (action: RuleAction) => void;
};

export function ActionFields({ source, action, onChange, promptAbove }: Props) {
  const { kind } = action;
  const change = (fields: Partial<RuleAction>) =>
    onChange({
      ...action,
      ...(kind === "agents.send" ? { approved: undefined } : {}),
      ...fields,
    });
  const input = (
    key: "title" | "recipient" | "fallback",
    label: string,
    placeholder?: string,
  ) => (
    <label className="block space-y-1 text-sm font-medium">
      {label}
      <input
        className={field}
        placeholder={placeholder}
        maxLength={key === "title" ? 500 : key === "recipient" ? 320 : 2000}
        value={action[key] ?? ""}
        onChange={(e) => change({ [key]: e.target.value })}
      />
    </label>
  );
  const body = (label: string, rows = 3, placeholder?: string) => (
    <label className="block space-y-1 text-sm font-medium">
      {label}
      <textarea
        className={`${field} resize-y`}
        rows={rows}
        maxLength={8000}
        value={action.text ?? ""}
        placeholder={placeholder}
        onChange={(e) => change({ text: e.target.value })}
      />
    </label>
  );
  const number = (
    key: "minutes" | "duration" | "limit" | "value",
    label: string,
    min: number,
    max: number,
  ) => (
    <label className="block space-y-1 text-sm font-medium">
      {label}
      <input
        type="number"
        className={field}
        min={min}
        max={max}
        step={key === "value" && kind !== "tasks.tomorrow" ? "any" : 1}
        required
        value={action[key] ?? ""}
        onChange={(e) =>
          change({
            [key]: e.target.value === "" ? undefined : Number(e.target.value),
          })
        }
      />
    </label>
  );
  const target = <RuleDestination {...{ source, action, onChange }} />;
  if (isMailOperation(kind))
    return (
      <MailActionFields
        kind={kind}
        source={source}
        action={action}
        onChange={onChange}
      />
    );
  const policy = taskPolicyKey(kind);
  if (policy)
    return (
      <div className="space-y-3">
        {target}
        {policy === "instruction" && body("Task analysis instruction")}
        {policy === "estimate" && body("Estimation instructions")}
        {policy === "tomorrow" && number("value", "Cutoff hour (0–23)", 0, 23)}
        {policy === "urgent" &&
          number(
            "value",
            "Hours before deadline, plus work estimate",
            0,
            10_080,
          )}
        {policy === "remind" &&
          number(
            "value",
            "Lead time in minutes (0 uses work estimate)",
            0,
            10_080,
          )}
      </div>
    );
  if (kind === "messages.label" || kind === "calendars.label")
    return (
      <div className="space-y-3">
        {target}
        <RuleLabel
          domain={kind === "messages.label" ? "messages" : "calendars"}
          value={action.label}
          onChange={(label) => change({ label })}
        />
      </div>
    );
  if (kind === "messages.later")
    return (
      <div className="space-y-3">
        {target}
        {number("minutes", "Default delay in minutes", 1, 10_080)}
        {!promptAbove &&
          body("Default message", 2, "Use the text after the command")}
        <p className="text-sm text-muted-foreground">
          Opens the time picker. You confirm the text and time before
          scheduling.
        </p>
      </div>
    );
  if (
    kind === "messages.reply" ||
    kind === "calendars.invite" ||
    kind === "contacts.extract"
  )
    return (
      <div className="space-y-3">
        {target}
        {number(
          "limit",
          kind === "messages.reply" ? "Recent messages" : "Recent lines",
          1,
          100,
        )}
        {!promptAbove && body("AI instructions", 6)}
        {kind === "calendars.invite" &&
          input("fallback", "Draft if no attendee email is found")}
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="flex-1">
            {kind === "contacts.extract"
              ? "Merge attributable details and keep existing profiles."
              : kind === "calendars.invite"
                ? "Checks contacts and opens the invitation for review."
                : "You can add instructions after the command. Replies stay in the composer."}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              onChange({ ...newAction(kind), target: action.target })
            }
          >
            Restore defaults
          </Button>
        </div>
      </div>
    );
  if (kind === "agents.draft" || kind === "agents.send")
    return (
      <div className="space-y-3">
        {target}
        {!promptAbove &&
          body("Command", 3, "Summarize the decisions and list next steps.")}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Include context from</legend>
          <div className="flex flex-wrap gap-1.5">
            {domains.map((d) => {
              const selected = action.context?.includes(d) ?? false;
              return (
                <button
                  type="button"
                  key={d}
                  className="rounded-lg border px-2 py-1 text-xs text-muted-foreground aria-pressed:border-foreground/50 aria-pressed:bg-muted aria-pressed:text-foreground"
                  aria-pressed={selected}
                  onClick={() =>
                    change({
                      context: selected
                        ? action.context?.filter((v) => v !== d)
                        : [...(action.context ?? []), d],
                    })
                  }
                >
                  {domainNames[d]}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            Only selected tabs are shared. Each includes the triggering item or
            up to five previews.
          </p>
        </fieldset>
        {kind === "agents.send" && (
          <label className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300">
            <input
              className="mt-1"
              type="checkbox"
              checked={!!action.approved}
              onChange={(e) => change({ approved: e.target.checked })}
            />
            Allow this rule to run the command immediately with the selected
            agent’s permissions.
          </label>
        )}
      </div>
    );
  return (
    <div className="min-w-0 space-y-3">
      {["mail.draft", "notes.append", "messages.text"].includes(kind) && target}
      {kind === "mail.draft" && input("recipient", "To", "name@example.com")}
      {kind === "contacts.save" && (
        <>
          {input("title", "Contact name")}
          {input("recipient", "Email")}
        </>
      )}
      {[
        "tasks.create",
        "tasks.followup",
        "notes.create",
        "calendars.event",
        "mail.draft",
      ].includes(kind) &&
        input("title", kind === "mail.draft" ? "Subject" : "Title")}
      {body(
        kind === "messages.text" || kind === "mail.draft"
          ? "Message"
          : kind === "notes.append" || kind === "notes.create"
            ? "Markdown"
            : "Notes",
      )}
      {(kind === "tasks.create" || kind === "tasks.followup") && (
        <label className="block space-y-1 text-sm font-medium">
          Priority
          <select
            className={field}
            value={action.priority ?? "important"}
            onChange={(e) =>
              change({ priority: e.target.value as RuleAction["priority"] })
            }
          >
            <option value="urgent">Urgent</option>
            <option value="important">Important</option>
            <option value="unimportant">Unimportant</option>
          </select>
        </label>
      )}
      {kind === "tasks.followup" &&
        number("minutes", "Due in minutes", 1, 525_600)}
      {kind === "calendars.event" && (
        <>
          {number(
            "minutes",
            "Minutes after the source date or current time",
            0,
            525_600,
          )}
          {number("duration", "Duration in minutes", 5, 1440)}
          <p className="text-sm text-muted-foreground">
            Review and save in Calendars.
          </p>
        </>
      )}
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">Insert a field</summary>
        <div className="mt-2 flex flex-wrap gap-1">
          {[
            "title",
            "text",
            "sender",
            "email",
            "account",
            "network",
            "start",
            "end",
          ].map((token) => (
            <button
              key={token}
              type="button"
              className="rounded border px-2 py-1 hover:bg-muted"
              onClick={() => change({ text: `${action.text ?? ""}{${token}}` })}
            >
              {`{${token}}`}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}
