import type { RuleAction, RuleEvent } from "./workspace";

export const templateFields = [
  "text",
  "title",
  "argument",
  "input",
  "selection",
  "sourceText",
  "sourceTitle",
  "sender",
  "email",
  "account",
  "network",
  "start",
  "end",
  "itemId",
  "chatId",
  "messageId",
  "threadId",
  "labels",
  "direction",
  "mailboxId",
  "calendarKey",
  "connectionId",
  "calendarId",
  "eventId",
  "etag",
  "revision",
  "now",
  "timezone",
  "requestId",
] as const;
const field = `(?:${templateFields.join("|")}|ai[.][A-Za-z][A-Za-z0-9_]{0,63}|(?:steps|result)(?:[.][\\w-]+)*)`;
export const templatePattern = new RegExp(`\\{(${field})\\}`, "g");
const exact = new RegExp(`^\\{(${field})\\}$`);
const unsafeKeys = new Set(["prototype", "__proto__", "constructor"]);

// Removing one action must never bind a later template to the wrong result.
export function dependsOnMissing(
  action: RuleAction,
  index: number,
  omitted: Set<number>,
) {
  if (action.requirePrevious && omitted.has(index - 1)) return true;
  for (const token of JSON.stringify(action).matchAll(templatePattern)) {
    const [key, step] = token[1].split(".");
    if (key === "result" && omitted.has(index - 1)) return true;
    if (key === "steps" && (!step || omitted.has(Number(step) - 1)))
      return true;
  }
  return false;
}

export function resultReferenceIssue(action: unknown, previousSteps: number) {
  for (const match of JSON.stringify(action).matchAll(templatePattern)) {
    const [root, index] = match[1].split(".");
    if (root !== "result" && root !== "steps") continue;
    if (!previousSteps)
      return "The first action cannot use a previous result. Choose an input field or add a lookup first.";
    if (
      root === "steps" &&
      index !== undefined &&
      (!/^[1-9]\d*$/.test(index) || Number(index) > previousSteps)
    )
      return `Action ${previousSteps + 1} can only use results from earlier actions. Check ${match[0]}.`;
  }
}

export function resolveField(key: string, item: RuleEvent): unknown {
  if (key === "labels") return item.labels?.join(", ");
  if (key === "sourceTitle") return item.sourceTitle ?? item.title;
  if (key === "sourceText") return item.sourceText ?? item.text;
  if (templateFields.some((name) => name === key))
    return item[key as (typeof templateFields)[number]];
  if (key.startsWith("ai.")) {
    const name = key.slice(3);
    if (!item.ai || !Object.hasOwn(item.ai, name) || unsafeKeys.has(name))
      throw new Error(`Missing prompt field {${key}}.`);
    return item.ai[name];
  }
  const [root, ...path] = key.split(".");
  let value: unknown = root === "result" ? item.steps?.at(-1) : item.steps;
  if (root === "steps" && path.length) path[0] = String(Number(path[0]) - 1);
  for (const part of path) {
    if (
      !value ||
      typeof value !== "object" ||
      unsafeKeys.has(part) ||
      !Object.hasOwn(value, part)
    )
      throw new Error(`Missing result field {${key}}.`);
    value = (value as Record<string, unknown>)[part];
  }
  if (value === undefined)
    throw new Error(`No value is available for {${key}}.`);
  return value;
}

export function fieldText(value: unknown) {
  return value === null || value === undefined
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
}

// Parse the user-authored structure first. A message containing braces, quotes
// or newlines cannot add a parameter or initiate another template expansion.
export function resolveOperationInput(input: string, item: RuleEvent) {
  function resolve(value: unknown, depth: number): unknown {
    if (depth > 14) throw new Error("The function input is nested too deeply.");
    if (Array.isArray(value)) return value.map((x) => resolve(x, depth + 1));
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, v]) => {
          if (unsafeKeys.has(key)) throw new Error("Invalid input field.");
          return [key, resolve(v, depth + 1)];
        }),
      );
    }
    if (typeof value !== "string") return value;
    function required(key: string) {
      const v = resolveField(key, item);
      if (v === undefined || v === null)
        throw new Error(`No value is available for {${key}}.`);
      return v;
    }
    const token = exact.exec(value);
    if (token) return required(token[1]);
    return value.replace(templatePattern, (_, key: string) =>
      fieldText(required(key)),
    );
  }
  const values = JSON.parse(input);
  if (!values || typeof values !== "object" || Array.isArray(values))
    throw new Error("Enter an object for the function inputs.");
  return resolve(values, 0) as Record<string, unknown>;
}

// Infer extra values from the configured destinations, never from item content.
export function promptFields(actions: unknown[]) {
  const fields = new Set<string>();
  for (const match of JSON.stringify(actions).matchAll(
    /\{ai\.([A-Za-z][A-Za-z0-9_]{0,63})\}/g,
  )) {
    if (!unsafeKeys.has(match[1])) fields.add(match[1]);
  }
  return [...fields];
}
