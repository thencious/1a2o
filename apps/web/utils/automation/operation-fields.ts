import type { RuleFunction } from "./operation-service";
import type { Domain } from "./workspace";
import { templateFields } from "./operation-input";

export type FunctionField = RuleFunction["fields"][number];

// Raw collection replacement bypasses the per-item conflict and approval UI.
// It is not an automatable operation. The shared single-item API is available.
const excluded = new Set(["workspace.save", "rules.save", "tasks.saveRules"]);
export const ruleFunctionAllowed = (name: string) => !excluded.has(name);
export const privateParameter = (key: string) =>
  ["ntfyToken", "ntfyTopic"].includes(key);

export function displayName(value: string) {
  const words = value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .toLowerCase();
  return (words[0]?.toUpperCase() + words.slice(1)).replace(/\bid\b/gi, "ID");
}
export function functionLabel(value: string) {
  const [group, action] = value.split(".");
  return action
    ? `${group === "workspace" ? "Tasks & Notes" : displayName(group)} · ${displayName(action)}`
    : displayName(group);
}

export function defaultInputs(fn: RuleFunction, source: Domain) {
  const initial: Record<string, unknown> = {};
  for (const { key, type, required } of fn.fields) {
    if (
      key === "workspace" ||
      (key === "source" && fn.name === "workspace.copy")
    )
      initial[key] = source === "notes" ? "notes" : "tasks";
    if (key === "timezone") initial[key] = "{timezone}";
    if (
      fn.name === "workspace.mutate" &&
      key === "revision" &&
      (source === "tasks" || source === "notes")
    )
      initial[key] = "{revision}";
    if (!required) continue;
    if (key === "requestId") initial[key] = "{requestId}";
    else if (key === "requestIds") initial[key] = ["{requestId}"];
    else if (key === "emailAccountId" && source === "mail")
      initial[key] = "{mailboxId}";
    else if (key === "chatId" && source === "messages")
      initial[key] = "{chatId}";
    else if (
      key === "messageId" &&
      source === fn.domain &&
      (source === "messages" || source === "mail")
    )
      initial[key] = "{messageId}";
    else if (key === "taskId" && fn.domain === "tasks" && source === "tasks")
      initial[key] = "{itemId}";
    else if (
      key === "id" &&
      fn.name.startsWith("workspace.") &&
      ["tasks", "notes"].includes(source)
    )
      initial[key] = "{itemId}";
    else if (key === "title" || key === "text" || key === "email")
      initial[key] = `{${key}}`;
    else if (
      source === "calendars" &&
      [
        "calendarId",
        "connectionId",
        "eventId",
        "etag",
        "start",
        "end",
      ].includes(key)
    )
      initial[key] = `{${key}}`;
    else if (key === "description") initial[key] = "{text}";
    else if (key === "location") initial[key] = "";
    else if (type === "boolean") initial[key] = false;
    else if (key === "contactKeys")
      initial[key] = source === "contacts" ? ["{itemId}", ""] : ["", ""];
    else if (key === "chatIds")
      initial[key] = source === "messages" ? ["{chatId}", ""] : ["", ""];
    else if (type === "array") initial[key] = [];
  }
  return initial;
}

// The selected function and operation are configuration, never instructions
// read from an incoming message or a model's output.
export function fixedParameter(key: string) {
  return ["operation", "op", "workspace", "domain", "source"].includes(key);
}

export function supportedValues(field: FunctionField, hasPrevious = false) {
  const values: string[] = [];
  if (fixedParameter(field.key)) return values;
  if (
    !/(?:^id$|Id$|^op$|^operation$|^revision$|^etag$|^workspace$|^domain$|^settings$|^fields$)/.test(
      field.key,
    )
  )
    values.push(`ai.${field.key}`);
  if (field.type === "string") values.push(...templateFields);
  if (hasPrevious)
    values.push(
      "result",
      `result.${field.key}`,
      "result.id",
      "result.items.0.id",
      `result.items.0.${field.key}`,
      "steps.1.id",
    );
  return [...new Set(values)];
}
export function parseInputs(
  value: string | undefined,
): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
      return parsed;
  } catch {}
  return {};
}
