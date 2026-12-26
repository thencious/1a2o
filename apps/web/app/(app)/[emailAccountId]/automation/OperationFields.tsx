"use client";
import { useState, type ReactNode } from "react";
import useSWR from "swr";
import { useRuleFunctions, workflowsUrl } from "@/hooks/useWorkflows";
import type { MonthCalendar } from "@/utils/calendar/month-types";
import type { Domain, RuleAction } from "@/utils/automation/workspace";
import {
  defaultInputs,
  displayName,
  functionLabel,
  parseInputs,
  supportedValues,
  type FunctionField,
} from "@/utils/automation/operation-fields";
import { RulePicker } from "./RulePicker";
import { AgentParameter, GroupParameter } from "./OperationPickers";
import { RuleDestination, field, OptionField } from "./RuleDestination";

type Props = {
  action: RuleAction;
  source: Domain;
  hasPrevious?: boolean;
  onChange: (action: RuleAction) => void;
};

export function OperationFields({
  action,
  source,
  onChange,
  hasPrevious,
}: Props) {
  const { data, error, mutate } = useRuleFunctions();
  const [search, setSearch] = useState("");
  const name = action.operation?.name ?? "";
  const fn = data?.find((f) => f.name === name);
  const inputs = parseInputs(action.operation?.input);
  const functions = data
    ?.filter(
      (f) =>
        f === fn ||
        `${functionLabel(f.name)} ${f.name} ${f.domain}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => functionLabel(a.name).localeCompare(functionLabel(b.name)));
  const update = (next: string, values: Record<string, unknown>) =>
    onChange({
      ...action,
      operation: next
        ? { name: next, input: JSON.stringify(values) }
        : undefined,
      approved: false,
    });
  const mutation = name === "workspace.mutate";
  const patch = (values: Record<string, unknown>) => {
    const next = { ...inputs, ...values };
    if (
      name.startsWith("workspace.") &&
      ("workspace" in values || "source" in values || "operation" in values)
    ) {
      const current = (next.workspace ?? next.source) === source;
      next.id = current && next.operation !== "create" ? "{itemId}" : undefined;
      if (mutation) next.revision = current ? "{revision}" : undefined;
      if (next.operation === "delete") {
        for (const key of ["title", "notes", "fields", "completed"])
          delete next[key];
      }
    }
    update(name, next);
  };
  const calendar =
    fn?.fields.some((f) => f.key === "connectionId") &&
    fn?.fields.some((f) => f.key === "calendarId");
  const visible =
    fn?.fields
      .filter(
        (f) =>
          !(
            mutation &&
            f.key === "id" &&
            (!inputs.operation || inputs.operation === "create")
          ) &&
          !(
            mutation &&
            inputs.operation === "delete" &&
            ["title", "notes", "fields", "completed"].includes(f.key)
          ) &&
          !(
            mutation &&
            f.key === "revision" &&
            (!inputs.revision || inputs.revision === "{revision}")
          ) &&
          !(f.key === "requestId" && inputs[f.key] === "{requestId}") &&
          !(
            f.key === "requestIds" &&
            JSON.stringify(inputs[f.key]) === '["{requestId}"]'
          ) &&
          (!calendar || !["connectionId", "calendarId"].includes(f.key)),
      )
      .map((f) =>
        mutation &&
        (f.key === "id" || (inputs.operation === "create" && f.key === "title"))
          ? { ...f, required: true }
          : f,
      ) ?? [];
  function render(f: FunctionField) {
    const { key } = f;
    const value = inputs[key];
    const set = (val: unknown) => patch({ [key]: val });
    if (key === "chatIds" || key === "contactKeys")
      return (
        <GroupParameter
          key={key}
          contacts={key === "contactKeys"}
          source={source}
          value={value}
          onChange={set}
        />
      );
    if (
      name === "agents.command" &&
      (key === "id" || key === "threadId" || key === "taskId")
    )
      return (
        <AgentParameter key={key} field={key} value={value} onChange={set} />
      );
    if (
      key === "chatId" ||
      key === "targetChatId" ||
      key === "emailAccountId"
    ) {
      const chat = key !== "emailAccountId";
      const targetChat = key === "targetChatId";
      const token = chat ? "{chatId}" : "{mailboxId}";
      const current = !targetChat && source === (chat ? "messages" : "mail");
      return (
        <RuleDestination
          key={key}
          source={source}
          destinationOnly={targetChat}
          action={{
            kind: chat ? "messages.text" : "mail.archive",
            target:
              typeof value === "string" && value !== token ? value : undefined,
          }}
          onChange={({ target }) =>
            set(target || (current ? token : undefined))
          }
        />
      );
    }
    const workspace =
      key === "taskId" && fn?.domain === "tasks"
        ? "tasks"
        : key === "id" && name.startsWith("workspace.")
          ? (inputs.workspace ?? inputs.source)
          : undefined;
    const item = workspace === "tasks" || workspace === "notes";
    const picker = item ? (
      <RuleDestination
        source={source}
        action={{
          kind: workspace === "tasks" ? "tasks.create" : "notes.append",
          target:
            typeof value === "string" && value !== "{itemId}"
              ? value
              : undefined,
        }}
        onChange={({ target }) =>
          set(target || (workspace === source ? "{itemId}" : undefined))
        }
      />
    ) : undefined;
    return (
      <Parameter
        hasPrevious={hasPrevious}
        key={`${name}-${key}`}
        spec={f}
        value={value}
        onChange={set}
        picker={picker}
      />
    );
  }
  const optional = visible.filter((f) => !f.required);
  if (error && !data)
    return (
      <button
        className="text-sm underline"
        type="button"
        onClick={() => mutate()}
      >
        Could not load functions. Retry
      </button>
    );
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap gap-2">
        <input
          aria-label="Search app functions"
          ref={(input) => {
            // Keep native form validation on the visible search field when
            // the companion function picker has no selection.
            input?.setCustomValidity(
              name ? "" : "Choose an app function from the list.",
            );
          }}
          className={`${field} min-w-24 flex-1`}
          placeholder="Search functions"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <RulePicker
          className="min-w-40 flex-[2]"
          label="App function"
          value={name}
          required
          placeholder={
            !data
              ? "Loading…"
              : name && !fn
                ? `Unavailable · ${name}`
                : functions?.length
                  ? "Choose a function…"
                  : "No matching functions"
          }
          options={[
            ...(name
              ? [
                  {
                    value: "",
                    label: "Clear selection",
                    detail:
                      "Clears this function and its inputs. Choose a new function before saving the automation.",
                  },
                ]
              : []),
            ...(functions?.map((f) => ({
              value: f.name,
              label: functionLabel(f.name),
              detail: f.description,
            })) ?? []),
          ]}
          onChange={(next) => {
            const choice = functions?.find((f) => f.name === next);
            update(
              choice?.name ?? "",
              choice ? defaultInputs(choice, source) : {},
            );
            setSearch("");
          }}
        />
      </div>
      {fn && (
        <div key={fn.name} className="min-w-0 space-y-3">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {fn.description.split(". ")[0]}
            {fn.description.includes(". ") ? "." : ""}
          </p>
          {calendar && (
            <CalendarParameter source={source} values={inputs} patch={patch} />
          )}
          {visible.filter((f) => f.required).map(render)}
          {!!optional.length && (
            <details
              open={
                optional.some(
                  (f) => inputs[f.key] !== undefined && f.key !== "timezone",
                ) || undefined
              }
            >
              <summary className="cursor-pointer text-xs text-muted-foreground">
                Optional fields
              </summary>
              <div className="mt-3 space-y-3">{optional.map(render)}</div>
            </details>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              required
              className="mt-1"
              checked={!!action.approved}
              onChange={(e) =>
                onChange({ ...action, approved: e.target.checked })
              }
            />
            <span>
              {fn.writes
                ? "Allow this automation to make changes immediately"
                : "Allow this automation to read this data"}{" "}
              using these inputs each time it runs.
            </span>
          </label>
        </div>
      )}
    </div>
  );
}

function Parameter({
  hasPrevious,
  picker,
  spec,
  value,
  onChange,
}: {
  spec: FunctionField;
  picker?: ReactNode;
  hasPrevious?: boolean;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const { key, type, options, required } = spec;
  const label = key === "messageId" ? "Message" : displayName(key);
  const tokens = supportedValues(spec, hasPrevious).filter(
    (t) => !picker || t.startsWith("result") || t.startsWith("steps."),
  );
  const token =
    typeof value === "string" &&
    value.startsWith("{") &&
    value.endsWith("}") &&
    tokens.includes(value.slice(1, -1))
      ? value.slice(1, -1)
      : "";
  const numeric = type === "number" || type === "integer";
  const choices =
    options ?? (type === "boolean" ? ["true", "false"] : undefined);
  const complex = type === "array" || type === "object";
  const raw =
    value === undefined
      ? ""
      : typeof value === "string"
        ? value
        : JSON.stringify(value);
  const [draft, setDraft] = useState<string>();
  const control = `${field} min-w-0 flex-1 font-normal`;
  const placeholder =
    spec.default !== undefined
      ? String(spec.default)
      : key === "localTime"
        ? "YYYY-MM-DDTHH:mm"
        : key === "start" || key === "end"
          ? "ISO date or time"
          : spec.format;
  return (
    <div className="min-w-0 space-y-1 text-sm">
      {(!picker || tokens.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="font-medium">{picker ? "Item source" : label}</span>
          {tokens.length > 0 && (
            <select
              className="h-9 min-w-32 max-w-[65%] truncate rounded-md border border-input bg-background py-0 pl-2 pr-8 text-sm text-foreground"
              aria-label={`${label} source`}
              value={token}
              onChange={(e) => {
                setDraft(undefined);
                onChange(e.target.value ? `{${e.target.value}}` : undefined);
              }}
            >
              <option value="">
                {picker ? "Choose item" : "Custom value"}
              </option>
              {tokens.map((t) => (
                <option key={t} value={t}>
                  {t === "messageId"
                    ? "Current message"
                    : t.startsWith("result.items.0.")
                      ? `First result · ${displayName(t.slice(15))}`
                      : t === "text"
                        ? "Prompt result or text"
                        : t === "timezone"
                          ? "Local time zone"
                          : t.startsWith("ai.")
                            ? `AI · ${label}`
                            : t.startsWith("result")
                              ? `Previous result${t.slice(6)}`
                              : t.startsWith("steps.")
                                ? "First result · ID"
                                : displayName(t)}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {!token &&
        (picker ??
          (choices ? (
            <select
              aria-label={label}
              required={required}
              className={control}
              value={raw}
              onChange={(e) =>
                onChange(
                  e.target.value === ""
                    ? undefined
                    : type === "boolean"
                      ? e.target.value === "true"
                      : e.target.value,
                )
              }
            >
              <option value="">
                {required ? "Choose…" : "Leave unchanged"}
              </option>
              {choices.map((v) => (
                <option key={v} value={v}>
                  {v === "true" ? "Yes" : v === "false" ? "No" : displayName(v)}
                </option>
              ))}
            </select>
          ) : complex ? (
            <textarea
              rows={2}
              aria-label={label}
              className={`${control} resize-y font-mono text-xs`}
              placeholder={type === "array" ? '["…"]' : "{…}"}
              value={draft ?? raw}
              required={required}
              onChange={(e) => {
                const text = e.target.value;
                setDraft(text);
                e.target.setCustomValidity("");
                if (!text.trim()) return onChange(undefined);
                try {
                  onChange(JSON.parse(text));
                } catch {
                  if (/^\{(?:steps|result|ai)\.[\w.-]+\}$/.test(text))
                    return onChange(text);
                  e.target.setCustomValidity(
                    "Check this value or choose a source.",
                  );
                  onChange(undefined);
                }
              }}
            />
          ) : (
            <input
              className={control}
              type={numeric ? "number" : "text"}
              step={type === "integer" ? 1 : "any"}
              placeholder={placeholder}
              aria-label={label}
              required={required && key !== "location" && key !== "description"}
              value={raw}
              onChange={(e) =>
                onChange(
                  !required && !e.target.value
                    ? undefined
                    : numeric && e.target.value
                      ? Number(e.target.value)
                      : e.target.value,
                )
              }
            />
          )))}
    </div>
  );
}

function CalendarParameter({
  source,
  values,
  patch,
}: {
  source: Domain;
  values: Record<string, unknown>;
  patch: (values: Record<string, unknown>) => void;
}) {
  const { data, error } = useSWR(
    `${workflowsUrl}?view=calendars`,
    async (url: string): Promise<MonthCalendar[]> => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Could not load your calendars.");
      return response.json();
    },
  );
  const selected = data?.find(
    (c) =>
      c.connectionId === values.connectionId &&
      c.calendarId === values.calendarId,
  );
  return (
    <OptionField
      label="Calendar"
      value={selected?.id}
      error={error}
      empty={source === "calendars" ? "Current calendar" : undefined}
      options={data?.map((c) => ({
        id: c.id,
        title: `${c.name} · ${c.accountEmail}`,
      }))}
      onChange={(id) => {
        const destination = data?.find((c) => c.id === id);
        patch({
          connectionId: destination?.connectionId ?? "{connectionId}",
          calendarId: destination?.calendarId ?? "{calendarId}",
        });
      }}
    />
  );
}
