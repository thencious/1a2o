"use client";
import { OutputFormat, PromptControls } from "./PromptControls";
import { stepConversation } from "@/utils/automation/prompt-scope";
import { TimerFields } from "./TimerFields";
import { InsertField, OutputField } from "./OutputField";
import { RuleDestination, field } from "./RuleDestination";
import { OperationFields } from "./OperationFields";
import { ContextTabs } from "./ContextTabs";
import { RuleLabel, type LabelEditorColors } from "./RuleLabel";
import { labelDestination } from "@/utils/automation/label-colors";
import { MailActionFields } from "./MailActionFields";
import { actionMailbox } from "@/utils/automation/mail-triggers";
import {
  isMailOperation,
  taskPolicyKey,
} from "@/utils/automation/action-catalog";
import {
  newAction,
  requiredOutput,
  type Domain,
  type PromptSettings,
  type RuleAction,
} from "@/utils/automation/workspace";

type Props = {
  source: Domain;
  mailboxId?: string;
  children?: React.ReactNode;
  colors?: LabelEditorColors;
  hasPrevious?: boolean;
  action: RuleAction;
  onChange: (action: RuleAction) => void;
};

export function ActionFields(props: Props) {
  const { action, children, onChange, source, mailboxId } = props;
  const destination = labelDestination(action);
  return (
    <div className="min-w-0 space-y-2">
      <DestinationFields {...props} />
      {destination && (
        <div className="grid min-w-0 items-start gap-x-3 gap-y-2 sm:grid-cols-2">
          <RuleLabel
            domain={destination}
            account={
              destination === "mail"
                ? actionMailbox(source, action, mailboxId)
                : undefined
            }
            value={action.label}
            colors={props.colors}
            onChange={(label) => onChange({ ...action, label })}
          />
          {children}
        </div>
      )}
      <StepPrompt {...props} />
    </div>
  );
}

function DestinationFields({
  source,
  action,
  onChange,
  hasPrevious,
  mailboxId,
}: Props) {
  const { kind } = action;
  const change = (fields: Partial<RuleAction>) =>
    onChange({
      ...action,
      ...(kind === "agents.send" || kind === "messages.send"
        ? { approved: undefined }
        : {}),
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
        required={kind !== "tasks.create" || key !== "minutes"}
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
  if (kind === "general.timer" && action.timer)
    return (
      <TimerFields
        source={source}
        value={action.timer}
        change={(timer) => onChange({ ...action, timer })}
      />
    );
  if (kind === "general.operation")
    return (
      <OperationFields
        hasPrevious={hasPrevious}
        source={source}
        action={action}
        onChange={onChange}
      />
    );
  if (isMailOperation(kind))
    return (
      <MailActionFields
        mailboxId={mailboxId}
        kind={kind}
        source={source}
        action={action}
        onChange={onChange}
      />
    );
  const policy = taskPolicyKey(kind);
  if (policy || kind === "tasks.calendar")
    return (
      <div className="space-y-3">
        {target}
        {policy === "instruction" && body("Task analysis instruction")}
        {policy === "estimate" && body("Estimation instructions")}
        {policy === "tomorrow" && (
          <>
            {number("value", "Cutoff hour (0–23)", 0, 23)}
            {body("Time interpretation", 4)}
          </>
        )}
        {policy === "analyze" && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!action.replaceManual}
              onChange={(e) => change({ replaceManual: e.target.checked })}
            />
            Replace manually edited timing
          </label>
        )}
      </div>
    );
  if (kind === "messages.label" || kind === "calendars.label") return target;
  if (kind === "messages.send")
    return (
      <div className="space-y-3">
        {target}
        {body("Message")}
        <InsertField
          hasPrevious={hasPrevious}
          onInsert={(token) => change({ text: `${action.text ?? ""}${token}` })}
        />
        <label className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300">
          <input
            className="mt-1"
            type="checkbox"
            checked={!!action.approved}
            onChange={(e) => change({ approved: e.target.checked })}
          />
          Allow this automation to send immediately to the selected
          conversation.
        </label>
      </div>
    );
  if (kind === "messages.later")
    return (
      <div className="space-y-3">
        {target}
        {number("minutes", "Default delay in minutes", 1, 10_080)}
        {body("Default message", 2, "Use the text after the command")}
        <p className="text-sm text-muted-foreground">
          Opens the time picker. You confirm the text and time before
          scheduling.
        </p>
      </div>
    );
  if (kind === "calendars.invite")
    return (
      <div className="space-y-3">
        {target}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={action.offerInviteLink !== false}
            onChange={(event) =>
              change({ offerInviteLink: event.target.checked })
            }
          />
          Offer a general invite link if no email is found
        </label>
        {input("fallback", "Draft to ask for an email address")}
        <p className="text-sm text-muted-foreground">
          Checks the conversation and contacts for guest emails. You review the
          event before saving. Links go into an unsent message draft.
        </p>
      </div>
    );
  if (kind === "contacts.save" && action.fromPrompt)
    return (
      <div className="space-y-2">
        {action.transform && target}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked
            onChange={() => onChange(newAction("contacts.save"))}
          />
          Use contact details from the prompt
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!action.includeProfiles}
            onChange={(event) =>
              change({ includeProfiles: event.target.checked })
            }
          />
          Also save verified participant profiles
        </label>
      </div>
    );
  if (kind === "agents.draft" || kind === "agents.send")
    return (
      <div className="space-y-3">
        {target}
        {body("Command", 3, "Summarize the decisions and list next steps.")}
        <ContextTabs
          actionSource={source}
          value={action.context}
          onChange={(context) => change({ context })}
        />
        {kind === "agents.send" && (
          <label className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300">
            <input
              className="mt-1"
              type="checkbox"
              checked={!!action.approved}
              onChange={(e) => change({ approved: e.target.checked })}
            />
            Allow this automation to run the command immediately with the
            selected agent’s permissions.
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
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={false}
              onChange={() =>
                onChange({ kind: "contacts.save", fromPrompt: true })
              }
            />
            Use contact details from the prompt
          </label>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 sm:items-end">
            {input("title", "Contact name")}
            {input("recipient", "Email")}
          </div>
        </>
      )}
      {[
        "tasks.create",
        "notes.create",
        "calendars.event",
        "mail.draft",
      ].includes(kind) &&
        input("title", kind === "mail.draft" ? "Subject" : "Title")}
      {kind === "general.input" ||
      kind === "general.show" ||
      kind === "general.chat" ? (
        <OutputField
          hasPrevious={hasPrevious}
          action={action}
          onChange={onChange}
        />
      ) : (
        body(
          kind === "messages.text" || kind === "mail.draft"
            ? "Message"
            : kind === "notes.append" || kind === "notes.create"
              ? "Markdown"
              : "Notes",
        )
      )}
      {kind === "tasks.create" && (
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 sm:items-end">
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
          {number("minutes", "Due in minutes (optional)", 1, 525_600)}
        </div>
      )}
      {kind === "calendars.event" && (
        <>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 sm:items-end">
            {number(
              "minutes",
              "Minutes after the source date or current time",
              0,
              525_600,
            )}
            {number("duration", "Duration in minutes", 5, 1440)}
          </div>
          <p className="text-sm text-muted-foreground">
            Review and save in Calendars.
          </p>
        </>
      )}
      {!kind.startsWith("general.") && (
        <InsertField
          hasPrevious={hasPrevious}
          onInsert={(token) => change({ text: `${action.text ?? ""}${token}` })}
        />
      )}
    </div>
  );
}

function StepPrompt({ action, source, onChange: change, hasPrevious }: Props) {
  const required = requiredOutput(action);
  const update = (patch: PromptSettings) =>
    change({
      ...action,
      approved: undefined,
      transform: { prompt: "", ...action.transform, ...patch },
    });

  return (
    <details
      className="text-xs text-muted-foreground"
      open={action.transform ? true : undefined}
    >
      <summary className="cursor-pointer">
        Generate content before this action
      </summary>
      <textarea
        rows={3}
        aria-label="Step prompt"
        placeholder={
          hasPrevious
            ? "Use the previous result to…"
            : "What should AI write for this action?"
        }
        className={`${field} my-2 resize-y leading-relaxed text-foreground`}
        value={action.transform?.prompt ?? ""}
        onChange={(e) =>
          change({
            ...action,
            approved: undefined,
            transform: { ...action.transform, prompt: e.target.value },
          })
        }
      />
      <PromptControls
        source={source}
        settings={action.transform ?? {}}
        required={required}
        targeted={!!stepConversation(action)}
        change={update}
      />
      <div className="mt-2 flex">
        <OutputFormat
          format={action.transform?.format}
          required={required}
          change={update}
        />
      </div>
    </details>
  );
}
