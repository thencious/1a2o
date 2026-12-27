import type { Domain, RuleAction, Workflow, PromptSettings } from "./workspace";
import { usesConversationTarget } from "./action-catalog";
import { listensFor } from "./trigger-logic";

export const matchHistorySize = 8;
export const tabPreviewSize = 5;
// Older saved rules and model drafts used the unit as the thread selector.
// Keep the count, but only the actual source decides what it counts.
export const scopeNames = [
  "item",
  "thread",
  "tab",
  "messages",
  "lines",
] as const;
export function normalizeScope(scope: (typeof scopeNames)[number]) {
  return scope === "messages" || scope === "lines" ? "thread" : scope;
}

export type PromptSource = PromptSettings &
  Partial<
    Pick<
      Workflow,
      | "trigger"
      | "orTriggers"
      | "promptSteps"
      | "prompt"
      | "actions"
      | "matchPolicy"
    >
  >;
export type PromptScope =
  | { scope: "item" }
  | { scope: "tab"; historyLimit: number }
  | { scope: "emails" | "lines"; historyLimit?: number };

export function threadSource(source: Domain, targeted = false) {
  return targeted || source === "messages" || source === "mail";
}

// A destination with an explicit conversation supplies the thread for its
// own writing step. A shared prompt normally reads the originating item.
export function stepConversation(action: RuleAction) {
  return usesConversationTarget(action)
    ? action.target || undefined
    : undefined;
}

export function sharedConversation(actions: RuleAction[] = []) {
  return actions.find(
    (a) => !a.transform && a.kind === "calendars.invite" && a.target,
  )?.target;
}

// Shared by the editor, command hints, previews and execution. An explicit
// thread with no count is All. Only omitted scopes inherit a default.
export function promptScope(
  source: Domain,
  settings: PromptSource,
  targeted = false,
): PromptScope {
  const { scope, historyLimit, format } = settings;
  if (scope === "item" || historyLimit === 0) return { scope: "item" };
  if (scope === "tab")
    return { scope, historyLimit: historyLimit ?? tabPreviewSize };
  const unit = source === "mail" && !targeted ? "emails" : "lines";
  if (scope) return { scope: unit, historyLimit };
  if (!threadSource(source, targeted)) return { scope: "item" };
  if (historyLimit) return { scope: unit, historyLimit };
  if (unit === "lines" && (format === "contacts" || format === "invitation"))
    return { scope: unit, historyLimit: format === "contacts" ? 100 : 50 };
  if (usesMatchWindow(settings))
    return { scope: unit, historyLimit: matchHistorySize };
  return { scope: "item" };
}

function usesMatchWindow(settings: PromptSource) {
  if (
    !settings.trigger ||
    (settings.promptSteps && !settings.promptSteps.includes("match"))
  )
    return false;
  const events = { trigger: settings.trigger, orTriggers: settings.orTriggers };
  return (
    (!!settings.matchPolicy && listensFor(events, "messages.received")) ||
    listensFor(events, "mail.inbox") ||
    listensFor(events, "mail.received") ||
    listensFor(events, "mail.sent")
  );
}

// Compare the evidence an instruction will receive, not how the editor
// serialized the selection. Keep the original selector for future edits.
export function scopeKey(
  source: Domain,
  settings: PromptSource,
  target = sharedConversation(settings.actions),
) {
  return JSON.stringify(promptScope(source, settings, !!target));
}

// Use the same resolved scope for matching, backfill and the editor. An
// explicitly selected default window can use the same evidence as an implicit one.
export function matchContext(source: Domain, settings: PromptSource) {
  const targeted = !!sharedConversation(settings.actions);
  const range = promptScope(source, settings, targeted);
  if (settings.context?.length) return "live";
  if (range.scope === "item") return "current";
  if (
    !targeted &&
    threadScope(range) &&
    range.historyLimit === matchHistorySize &&
    usesMatchWindow(settings)
  )
    return "window";
  return "live";
}

export function threadScope(
  value: PromptScope,
): value is Extract<PromptScope, { scope: "lines" | "emails" }> {
  return value.scope === "emails" || value.scope === "lines";
}

export function scopeProblem(
  source: Domain,
  settings: PromptSettings,
  targeted = false,
) {
  if (!settings.scope) return;
  if (source === "all" && settings.scope === "tab")
    return "Use Current item and choose a tab under Include context from.";
  if (
    normalizeScope(settings.scope) === "thread" &&
    !threadSource(source, targeted)
  )
    return "This input has no thread. Choose Current item or This tab.";
  if (settings.scope !== "item" && settings.historyLimit === 0)
    return "Use Current item or enter a positive context count.";
  if (settings.scope === "item" && settings.historyLimit)
    return "Current item does not take a history count.";
}

export function scopeNotice(settings: PromptSource) {
  if (
    settings.prompt?.trim() &&
    settings.trigger === "mail.inbox" &&
    settings.actions?.some(
      (a) => a.kind === "mail.label" && !a.target && !a.transform,
    ) &&
    matchContext("mail", settings) === "live"
  )
    return "Bulk labeling of older mail uses previews. It skips automations that need live context.";
}

export function scopeDescription(value: PromptScope) {
  if (value.scope === "item") return "Current item";
  const unit = value.scope === "tab" ? "items" : value.scope;
  if (!value.historyLimit) return "the full thread";
  return `${value.historyLimit} recent ${value.historyLimit === 1 ? unit.slice(0, -1) : unit}`;
}
