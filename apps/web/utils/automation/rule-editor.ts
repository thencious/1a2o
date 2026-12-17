import type { LocalRule, RuleDomain } from "./local-rules";
import {
  defaultTaskRules,
  taskActionNames,
  type TaskRule,
} from "@/utils/todo/task-rules";
import {
  conversationCommand,
  needsApproval,
  taskPolicyKey,
} from "./action-catalog";
import { blankAction, blankWorkflow } from "./examples";
import {
  manualTrigger,
  boundTrigger,
  hotkeyTrigger,
  textTrigger,
} from "./activation";
import {
  triggersAgentLoop,
  domainNames,
  actionNames,
  actionDomain,
  newAction,
  type RuleAction,
  describeRule,
  timedTrigger,
  triggerDomain,
  type Domain,
  type Workflow,
  type Trigger,
} from "./workspace";

// The same editor covers first-match classifiers, task policies and independent
// workflows. Only the current trigger decides which runner owns a saved rule.
export type EditorRule = Workflow & {
  classifier?: boolean;
  label?: string;
  policy?: Pick<TaskRule, "action" | "value">;
};
// Remember vacant slots while several rules use another trigger. Returning
// them in any order must keep the fallback below the more specific labels.
export function nativeSlots(rules: Workflow[], count: number) {
  const reserved = new Set(
    rules.flatMap((rule) =>
      rule.nativeIndex === undefined ? [] : [rule.nativeIndex],
    ),
  );
  let slot = 0;
  return Array.from({ length: count }, () => {
    while (reserved.has(slot)) slot++;
    return slot++;
  });
}
export function asClassifier(
  domain: RuleDomain,
  r: LocalRule,
  nativeIndex?: number,
): EditorRule {
  return {
    id: r.id,
    nativeIndex,
    name: r.name,
    enabled: r.enabled,
    trigger: domain === "messages" ? "messages.received" : "calendars.created",
    filters: [],
    actions: r.steps ?? [],
    classifier: true,
    label: r.action === "label" ? r.label : undefined,
    prompt: r.condition,
  };
}
export function asPolicy(r: TaskRule, nativeIndex?: number): EditorRule {
  return {
    id: r.id,
    nativeIndex,
    name: r.name,
    enabled: r.enabled,
    trigger: "tasks.created",
    filters: [],
    actions: [],
    policy: { action: r.action, value: r.value },
    prompt: r.condition,
  };
}
export function defaultEditorRule(domain: Domain): EditorRule {
  const rule = blankWorkflow(domain);
  if (domain === "messages" || domain === "calendars")
    return { ...rule, actions: [], label: "", classifier: true };
  if (domain === "tasks")
    return {
      ...rule,
      actions: [],
      policy: { action: "instruction", value: 0 },
    };
  return rule;
}
export function localValue(r: EditorRule): LocalRule {
  if (!r.classifier || !classificationTrigger(r.trigger) || r.filters.length)
    throw new Error("Choose a valid classification trigger.");
  return {
    id: r.id,
    name: r.name.trim(),
    enabled: r.enabled,
    action: r.label !== undefined ? "label" : "actions",
    label: r.label ?? "",
    condition: r.prompt?.trim() ?? "",
    steps: r.actions.length ? r.actions : undefined,
  };
}
export function workflowValue({
  policy,
  classifier,
  label,
  ...rule
}: EditorRule): Workflow {
  if (policy || classifier || label !== undefined)
    throw new Error("This rule needs its original action.");
  return rule;
}
export function taskValue(r: EditorRule): TaskRule {
  if (!r.policy || r.trigger !== "tasks.created")
    throw new Error("Choose a task action.");
  return {
    id: r.id,
    name: r.name.trim(),
    enabled: r.enabled,
    ...r.policy,
    condition: r.prompt ?? "",
  };
}
export const taskWhen: Record<TaskRule["action"], string> = {
  analyze: "New task or title change",
  instruction: "Task analysis",
  estimate: "Task analysis",
  tomorrow: "Task analysis",
  manual: "Task analysis",
  timed: "Timed deadline",
  all_day: "Date-only deadline",
  duplicates: "Before calendar sync",
  remind: "Before a deadline · task reminder",
  urgent: "Deadline approaches",
};
export function taskActionText(policy: NonNullable<EditorRule["policy"]>) {
  const { action, value } = policy;
  const suffix =
    action === "tomorrow"
      ? `${String(value).padStart(2, "0")}:00`
      : action === "urgent"
        ? `${value} h`
        : action === "remind"
          ? value
            ? `${value} min`
            : "work estimate"
          : "";
  return taskActionNames[action] + (suffix ? ` · ${suffix}` : "");
}
export function actionSummary(action: RuleAction) {
  const { kind } = action;
  const policy = taskPolicyKey(kind);
  const description =
    policy && action.value !== undefined
      ? taskActionText({ action: policy, value: action.value })
      : actionNames[kind];
  const label = action.label ? ` ${action.label}` : "";
  return `${domainNames[actionDomain(kind)]} · ${description}${label}`;
}
export function resetApprovals(actions: RuleAction[]) {
  return actions.map((a) =>
    needsApproval(a.kind) ? { ...a, approved: false } : a,
  );
}
export function triggerSummary(rule: EditorRule) {
  return rule.policy ? taskWhen[rule.policy.action] : describeRule(rule);
}
export function usesActionPrompt(r: EditorRule) {
  if (r.classifier || r.policy || r.actions.length !== 1 || r.prompt)
    return false;
  const kind = r.actions[0].kind;
  return (
    kind === "agents.send" ||
    kind === "agents.draft" ||
    (boundTrigger(r.trigger) && conversationCommand(kind))
  );
}
export function promptSummary(rule: EditorRule) {
  if (usesActionPrompt(rule))
    return rule.actions[0].text?.trim() || "Text after trigger";
  return rule.prompt?.trim() || "";
}
export function updateEditorRule(
  rule: EditorRule,
  patch: Partial<EditorRule>,
): EditorRule {
  const next = { ...rule, ...patch };
  if (patch.filters?.length && next.classifier)
    return switchTrigger(next, next.trigger);
  if (
    ["command", "prompt", "promptMode", "filters", "minutes", "arguments"].some(
      (key) => Object.hasOwn(patch, key),
    )
  ) {
    next.actions = resetApprovals(next.actions);
  }
  return patch.filters?.length === 0 ? restoreClassifier(next) : next;
}
// Editing proceeds top-to-bottom. When an action has its own built-in AI step,
// move the user's wording there rather than asking another model first.
export function changeRuleActions(
  draft: EditorRule,
  actions: RuleAction[],
  classifier: boolean,
  label?: string,
): Partial<EditorRule> {
  const result: Partial<EditorRule> = { actions, classifier, label };
  if (classifier) return { ...result, promptMode: undefined };
  const previous = draft.actions[0];
  const next = actions[0];
  const replacing = next && next.kind !== previous?.kind;
  if (!replacing || actions.length !== 1) return result;
  const direct = usesActionPrompt({
    ...draft,
    actions,
    classifier: false,
    prompt: undefined,
  });
  const written =
    previous &&
    usesActionPrompt(draft) &&
    previous.text !== newAction(previous.kind).text
      ? previous.text
      : draft.prompt;
  if (direct) {
    if (written?.trim()) result.actions = [{ ...next, text: written }];
    result.prompt = undefined;
    result.promptMode = undefined;
  } else if (written && !draft.prompt) {
    result.prompt = written;
    result.promptMode = "write";
  }
  return result;
}
export function switchTrigger(r: EditorRule, trigger: Trigger): EditorRule {
  const domain = triggerDomain(trigger);
  const bound = boundTrigger(trigger);
  const manual = manualTrigger(trigger);
  const sameBindingType =
    textTrigger(trigger) === textTrigger(r.trigger) &&
    hotkeyTrigger(trigger) === hotkeyTrigger(r.trigger);
  const current = [...r.actions];
  if (r.policy) {
    const { action, value } = r.policy;
    if (action !== "instruction" || r.prompt?.trim())
      current.unshift({
        kind: `tasks.${action}`,
        ...(action !== "instruction" && { value }),
        ...(r.prompt && { text: r.prompt }),
      });
  } else if (r.label)
    current.unshift({
      kind:
        triggerDomain(r.trigger) === "messages"
          ? "messages.label"
          : "calendars.label",
      label: r.label,
    });
  const actions = resetApprovals(current).map((a) => {
    if (triggersAgentLoop(a.kind, domain, manual))
      return { ...a, kind: "agents.draft" as const, approved: false };
    return a;
  });
  const interactive =
    bound &&
    actions.length === 1 &&
    conversationCommand(actions[0].kind) &&
    !r.prompt;
  const { policy, classifier, label, ...base } = r;
  const next: EditorRule = {
    ...base,
    trigger,
    filters: manual ? [] : r.filters,
    minutes: timedTrigger(trigger) ? (r.minutes ?? 30) : undefined,
    command: bound ? (sameBindingType ? r.command : "") : undefined,
    arguments:
      textTrigger(trigger) && sameBindingType ? r.arguments : undefined,
    prompt: interactive || policy ? undefined : r.prompt,
    promptMode: interactive || policy ? undefined : r.promptMode,
    actions: actions.length ? actions : [blankAction(domain)],
  };
  return restoreClassifier(next);
}

export function classificationTrigger(trigger: Trigger) {
  return trigger === "messages.received" || trigger === "calendars.created";
}

// A round trip through a shortcut must restore first-match classification,
// including the original priority. Explicit targets and filters stay independent.
function restoreClassifier(rule: EditorRule): EditorRule {
  if (
    rule.nativeIndex === undefined ||
    !classificationTrigger(rule.trigger) ||
    rule.filters.length ||
    !rule.prompt?.trim() ||
    rule.prompt.length > 4000 ||
    rule.promptMode === "write"
  )
    return rule;
  const first = rule.actions[0];
  if (first?.kind === `${triggerDomain(rule.trigger)}.label` && first.target)
    return rule;
  const label =
    first?.kind === `${triggerDomain(rule.trigger)}.label`
      ? first.label
      : undefined;
  const steps = label !== undefined ? rule.actions.slice(1) : rule.actions;
  if (steps.length > 8 || (label && label.length > 60)) return rule;
  return {
    ...rule,
    classifier: true,
    label,
    promptMode: undefined,
    actions: steps,
  };
}

export function changePolicyAction(
  draft: EditorRule,
  next: RuleAction,
): EditorRule {
  const policy = draft.policy;
  if (!policy || next.kind === `tasks.${policy.action}`) return draft;
  const deadline = policy.action === "urgent" || policy.action === "remind";
  const event = switchTrigger(draft, deadline ? "tasks.due" : "tasks.created");
  const prompt =
    policy.action === "instruction" || policy.action === "estimate"
      ? draft.prompt
      : undefined;
  const newPolicy = taskPolicyKey(next.kind);
  if (newPolicy) {
    const custom = newPolicy === "instruction" || newPolicy === "estimate";
    return restorePolicy({
      ...event,
      actions: [custom && prompt ? { ...next, text: prompt } : next],
    });
  }
  const before = { ...event, prompt };
  return updateEditorRule(before, changeRuleActions(before, [next], false));
}

export function taskTiming(rule: EditorRule) {
  if (rule.policy) return rule.policy;
  const first = rule.actions[0];
  const action = first && taskPolicyKey(first.kind);
  if (
    !action ||
    first.target ||
    rule.actions.length !== 1 ||
    rule.filters.length ||
    rule.prompt?.trim()
  )
    return;
  return { action, value: first.value ?? 0 };
}
export function restorePolicy(rule: EditorRule): EditorRule {
  const policy = taskTiming(rule);
  if (!policy) return rule;
  const condition =
    rule.actions[0]?.text ??
    (policy.action === "instruction"
      ? ""
      : (defaultTaskRules().find((r) => r.action === policy.action)
          ?.condition ?? ""));
  return {
    id: rule.id,
    name: rule.name,
    enabled: rule.enabled,
    nativeIndex: rule.nativeIndex,
    trigger: "tasks.created",
    policy,
    prompt: condition,
    filters: [],
    actions: [],
  };
}
