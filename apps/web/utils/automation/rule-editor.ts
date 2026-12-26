import { withCooldown } from "./cooldown";
import {
  keepFilters,
  syncTrigger,
  isSyncTrigger,
  triggerGroups,
  type TriggerGroup,
  negated,
  alternative,
  triggerExpression,
} from "./trigger-logic";
import {
  eventTitle,
  visibleGroups,
  scopedTrigger,
  storeGroups,
  isMailEvent,
} from "./mail-triggers";
import { incomingOnly, withIncomingScope } from "./mail-workflows";
import { functionLabel } from "./operation-fields";

import { getIntegrationToolSpec } from "@/utils/mcp/tool-specs";
import { taskActionNames } from "@/utils/todo/task-rules";
import { scopeKey } from "./prompt-scope";
import { timerDescription, type TimerSpec } from "./timers";
import { needsApproval, taskPolicyKey } from "./action-catalog";
import { blankAction, blankWorkflow } from "./examples";
import {
  manualTrigger,
  boundTrigger,
  hotkeyTrigger,
  textTrigger,
} from "./activation";
import {
  triggersAgentLoop,
  canCombineEvents,
  actionGroups,
  actionNames,
  actionDomain,
  newAction,
  type RuleAction,
  describeRule,
  timerTrigger,
  triggerDomain,
  type Domain,
  type Workflow,
  type Trigger,
  supportsFilter,
} from "./workspace";

export type EditorRule = Workflow & {
  setup?: Workflow;
};
export function defaultEditorRule(
  domain: Domain,
  mailboxId?: string,
): EditorRule {
  const rule = blankWorkflow(domain);
  if (domain === "mail" && mailboxId)
    return {
      ...rule,
      mailboxId,
      trigger: "mail.inbox",
      filters: [incomingOnly],
      matchPolicy: "all",
      actions: [newAction("mail.label")],
    };
  if (domain === "messages" || domain === "calendars")
    return {
      ...rule,
      trigger: syncTrigger(domain),
      matchPolicy: "all",
      actions: [newAction(`${domain}.label`)],
    };
  return rule;
}
export function workflowValue({ setup, ...rule }: EditorRule): Workflow {
  return rule;
}
export function actionSummary(action: RuleAction, source?: Domain) {
  const { kind } = action;
  if (kind === "general.timer" && action.timer)
    return `Set timer · ${action.timer.name} · ${timerDescription(action.timer, source)}`;
  const policy = taskPolicyKey(kind);
  const description =
    policy === "tomorrow" && action.value !== undefined
      ? `${taskActionNames[policy]} · ${String(action.value).padStart(2, "0")}:00`
      : actionNames[kind];
  const label = action.label ? ` ${action.label}` : "";
  if (action.operation) return functionLabel(action.operation.name);
  if (actionDomain(kind) === "general") return description;
  return `${actionGroups[actionDomain(kind)]} · ${description}${label}`;
}
export function resetApprovals(actions: RuleAction[]) {
  return actions.map((a) =>
    needsApproval(a.kind) ? { ...a, approved: false } : a,
  );
}
// Both the compact trigger and its explanation must describe the same filters.
// Keep complex filters verbatim instead of dropping part of the condition.
export function mailboxScope(filters: Workflow["filters"]) {
  if (
    new Set(filters.map((f) => f.field)).size !== filters.length ||
    !filters.every(
      (f) =>
        !negated(f.join) &&
        !alternative(f.join) &&
        f.operator === "equals" &&
        ["thread", "direction", "mailStage"].includes(f.field),
    )
  )
    return;
  const value = (key: string) => filters.find((f) => f.field === key)?.value;
  return {
    direction: value("direction"),
    thread: value("thread"),
    stage: value("mailStage"),
  };
}

export function triggerSummary(rule: EditorRule, timers?: TimerSpec[]) {
  const scope =
    !rule.orTriggers?.length &&
    rule.trigger === "mail.inbox" &&
    mailboxScope(rule.filters);
  if (scope) {
    const label = visibleGroups(rule)
      .map((g) => eventTitle(g.trigger, true))
      .join(" OR ");
    return withCooldown(
      [label, scope.thread, scope.stage].filter(Boolean).join(" · "),
      rule.cooldownMs,
    );
  }
  return describeRule(rule, timers);
}
export function promptSummary(rule: EditorRule) {
  return rule.prompt?.trim() || "";
}
export function updateEditorRule(
  rule: EditorRule,
  patch: Partial<EditorRule>,
): EditorRule {
  const next = { ...rule, ...patch };
  if (manualTrigger(next.trigger)) next.matchPolicy = undefined;
  // An approval covers its inputs, including every earlier step it may read.
  if (patch.actions) {
    const changed = patch.actions.findIndex((a, i) => a !== rule.actions[i]);
    if (changed >= 0) {
      const moved =
        rule.actions.includes(patch.actions[changed]) ||
        patch.actions.length < rule.actions.length;
      const firstDependent = moved ? changed : changed + 1;
      next.actions = [
        ...patch.actions.slice(0, firstDependent),
        ...resetApprovals(patch.actions.slice(firstDependent)),
      ];
    }
  }
  if (
    triggerDomain(next.trigger) === "mail" &&
    (rule.mailboxId !== next.mailboxId ||
      rule.timerId !== next.timerId ||
      rule.setup?.mailboxId !== next.setup?.mailboxId)
  ) {
    next.actions = next.actions.map((a) =>
      !a.target && (a.folder || a.channel || a.integration)
        ? retargetMailAction(a)
        : a,
    );
  }
  if (
    [
      "command",
      "prompt",
      "matchPolicy",
      "exclusiveGroup",
      "format",
      "filters",
      "mailboxId",
      "trigger",
      "orTriggers",
      "timerId",
      "includePast",
      "setup",
      "arguments",
      "context",
      "skipUnchanged",
      "cooldownMs",
    ].some((key) => Object.hasOwn(patch, key)) ||
    ((Object.hasOwn(patch, "scope") || Object.hasOwn(patch, "historyLimit")) &&
      scopeKey(triggerDomain(rule.trigger), rule) !==
        scopeKey(triggerDomain(next.trigger), next))
  ) {
    next.actions = resetApprovals(next.actions);
  }
  return next;
}
// A prompt is independent of the destination. New actions that need a typed
// result can suggest a format, but never overwrite a user's instructions.
export function changeRuleActions(
  draft: EditorRule,
  actions: RuleAction[],
): Partial<EditorRule> {
  const result: Partial<EditorRule> = { actions };
  const [next] = actions;
  if (!next || actions.length !== 1 || next.kind === draft.actions[0]?.kind)
    return result;
  if (
    next.transform &&
    !next.target &&
    !draft.prompt?.trim() &&
    (draft.trigger.startsWith("messages.") ||
      (draft.trigger.startsWith("tasks.") && next.transform.format === "task"))
  ) {
    const { transform, ...action } = next;
    return {
      ...result,
      ...transform,
      ...(draft.scope || draft.historyLimit !== undefined
        ? { scope: draft.scope, historyLimit: draft.historyLimit }
        : {}),
      actions: [action],
    };
  }
  if (next.kind === "tasks.analyze" && draft.format === "task")
    result.actions = [{ kind: "tasks.analyze" }];
  if (next.kind === "contacts.save" && draft.format === "contacts")
    result.actions = [{ kind: next.kind, fromPrompt: true }];
  if (next.kind === "calendars.invite" && draft.format === "invitation")
    result.actions = [{ ...next, transform: undefined }];
  if (next.kind === "agents.draft" && draft.prompt?.trim())
    result.actions = [{ ...next, text: "{text}" }];
  return result;
}
export function chooseTrigger(
  r: EditorRule,
  trigger: Trigger,
  mailboxId?: string,
  fresh = false,
) {
  if (!mailboxId || !isMailEvent(trigger))
    return switchTrigger(r, trigger, fresh);
  const next = switchTrigger(r, scopedTrigger(trigger, true), fresh);
  const groups = visibleGroups(next).map((g) => ({ ...g, trigger }));
  return { ...next, ...storeGroups(groups, mailboxId) };
}

export function switchTrigger(
  r: EditorRule,
  trigger: Trigger,
  fresh = false,
): EditorRule {
  const domain = triggerDomain(trigger);
  const bound = boundTrigger(trigger);
  const manual = manualTrigger(trigger);
  const sameBindingType =
    textTrigger(trigger) === textTrigger(r.trigger) &&
    hotkeyTrigger(trigger) === hotkeyTrigger(r.trigger);
  const pristine =
    !r.prompt?.trim() &&
    r.actions.length === 1 &&
    (JSON.stringify(r.actions[0]) === JSON.stringify(blankAction(domain)) ||
      (r.actions[0].kind === `${domain}.label` &&
        !r.actions[0].label &&
        !r.actions[0].target));
  const useInput = fresh && bound && !boundTrigger(r.trigger) && pristine;
  const current = [...r.actions];
  const actions = resetApprovals(current).map((action) => {
    const a =
      action.runLate && !timerTrigger(trigger)
        ? { ...action, runLate: undefined }
        : action;
    if (triggersAgentLoop(a.kind, domain, manual))
      return { ...a, kind: "agents.draft" as const, approved: false };
    return a;
  });
  const { setup, ...base } = r;
  const groups = triggerGroups(r);
  const primary = retargetGroup(groups[0], trigger);
  const alternatives = groups.slice(1).flatMap((group) => {
    if (trigger === "agents.run") return [];
    if (group.trigger === r.trigger) return [retargetGroup(group, trigger)];
    if (canCombineEvents(trigger, group.trigger)) return [group];
    return [];
  });
  const next: EditorRule = {
    ...base,
    ...triggerExpression([primary, ...alternatives]),
    mailboxId: trigger === "mail.inbox" ? r.mailboxId : undefined,
    timerId: timerTrigger(trigger) ? r.timerId : undefined,
    ...(timerTrigger(trigger) && setup && { setup }),
    command: bound ? (sameBindingType ? r.command : "") : undefined,
    arguments:
      textTrigger(trigger) && sameBindingType ? r.arguments : undefined,
    matchPolicy: manual
      ? undefined
      : (r.matchPolicy ??
        (isSyncTrigger(trigger) &&
        (!r.prompt?.trim() || r.promptSteps?.includes("match"))
          ? "all"
          : undefined)),
    actions: useInput
      ? [newAction("general.input")]
      : actions.length
        ? actions
        : [blankAction(domain)],
  };
  return next;
}

export function retargetGroup(
  group: TriggerGroup,
  trigger: Trigger,
  scoped = false,
): TriggerGroup {
  if (group.trigger === trigger) return group;
  const source = scopedTrigger(trigger, scoped);
  let filters =
    trigger === "agents.run"
      ? []
      : keepFilters(
          group.filters,
          (f) =>
            supportsFilter(source, f.field) &&
            // A mailbox feed's direction is the event itself.
            (f.field !== "direction" ||
              (group.trigger !== "mail.inbox" && source !== "mail.inbox")),
        );
  if (trigger === "mail.inbox") filters = withIncomingScope(filters);
  return { trigger, filters };
}

export function newTriggerGroup({
  trigger,
  filters,
}: TriggerGroup): TriggerGroup {
  // Retain the visible direction when starting another mailbox alternative.
  const scope =
    trigger === "mail.inbox"
      ? filters.filter((f) => f.field === "direction")
      : [];
  return { trigger, filters: scope };
}

// Message, channel, folder and remote integration IDs belong to an account.
// Labels are matched by name and can follow a rule to another inbox.
export function retargetMailAction(
  action: RuleAction,
  target?: string,
): RuleAction {
  const remoteFields = getIntegrationToolSpec(
    action.integration?.name,
    action.integration?.tool,
  )
    ?.args.filter((arg) => arg.control.type === "remote-select")
    .flatMap((a) => [a.key, a.displayValueKey]);
  return {
    ...action,
    target: target || undefined,
    messageId: undefined,
    channel: undefined,
    folder: undefined,
    approved: undefined,
    integration: action.integration
      ? {
          ...action.integration,
          args: Object.fromEntries(
            Object.entries(action.integration.args).filter(
              ([k]) => !remoteFields?.includes(k),
            ),
          ),
        }
      : undefined,
  };
}

export function editorMailbox(
  rule: EditorRule,
  rules: Workflow[],
  current?: string,
) {
  if (triggerDomain(rule.trigger) !== "mail") return;
  if (boundTrigger(rule.trigger)) return current;
  if (!timerTrigger(rule.trigger)) return rule.mailboxId;
  if (rule.setup) return rule.setup.mailboxId;
  if (!rule.timerId) return;
  return rules.find((r) => r.actions.some((a) => a.timer?.id === rule.timerId))
    ?.mailboxId;
}
