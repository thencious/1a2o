import { labelPriority, isLabelAction } from "./rule-labels";
import { listensForSync, triggersFor } from "./trigger-logic";
import { manualTrigger } from "./activation";
import { promptFields } from "./operation-input";
import type { EditorRule } from "./rule-editor";
import {
  requiredOutput,
  sharedOutput,
  taskPrompt,
  type RuleAction,
  type PromptSettings,
  type Workflow,
} from "./workspace";
import { commandPrompts } from "@/utils/messages/command-prompts";

export function needsOutput(rule: Workflow) {
  return (
    !!rule.format ||
    promptFields(rule.actions.filter((a) => !a.transform)).length > 0
  );
}

export function usesOutput(rule: Workflow) {
  return (
    needsOutput(rule) ||
    rule.actions.some(
      (a) =>
        a.transform ||
        a.kind === "messages.later" ||
        a.kind === "general.timer" ||
        /\{(?:title|text)\}/.test(JSON.stringify(a)),
    )
  );
}

export function sharedCondition(rule: Workflow) {
  return !manualTrigger(rule.trigger);
}

// A name, order, destination or other non-semantic edit does not require a
// fresh AI request. Changing how an action consumes the result can.
function semantics(rule: Workflow) {
  return JSON.stringify([
    rule.prompt?.trim(),
    triggersFor(rule),
    rule.format,
    needsOutput(rule),
    usesOutput(rule),
    // An unresolved conflict can be fixed by changing where the label
    // applies or opting out of a group while keeping the exact prompt.
    rule.promptReview?.state === "unclear" && {
      mailbox: rule.mailboxId,
      labels: rule.actions.filter(isLabelAction).map((a) => ({
        target: a.target,
        message: a.messageId,
        label: a.label,
        labelGroup: a.labelGroup,
        group: labelPriority(rule, a).exclusiveGroup,
      })),
    },
    rule.actions.map((a) => [
      a.kind,
      a.operation?.name,
      !!a.transform,
      a.transform?.format,
    ]),
  ]);
}

export function prepareRuleSave<T extends EditorRule>(
  draft: T,
  previous?: Workflow,
): T {
  const actions = draft.actions.map((action) => {
    const next =
      action.transform && !action.transform.prompt.trim()
        ? { ...action, transform: undefined }
        : action;
    return next.labelGroup !== undefined && !next.labelGroup.trim()
      ? { ...next, labelGroup: undefined }
      : next;
  });
  const rule = {
    ...draft,
    format: sharedOutput(actions) ?? draft.format,
    actions: actions.map((action) => {
      const format = requiredOutput(action);
      if (!action.transform || !format || format === action.transform.format)
        return action;
      return { ...action, transform: { ...action.transform, format } };
    }),
  };
  const enabled = rule.promptReview?.enable ?? rule.enabled;
  if (!rule.prompt?.trim()) {
    return {
      ...rule,
      enabled,
      prompt: undefined,
      matchPolicy: listensForSync(rule) ? "all" : undefined,
      format: undefined,
      actions: rule.actions.map((action) =>
        actionWithoutSharedPrompt(action, rule),
      ),
      promptReview: undefined,
      promptSteps: undefined,
    };
  }
  if (previous && semantics(rule) === semantics(previous)) return rule;
  return {
    ...rule,
    enabled: false,
    matchPolicy: undefined,
    promptSteps: undefined,
    promptReview: {
      state: "pending",
      enable: enabled,
      token: crypto.randomUUID(),
    },
  };
}

export const reviewEvent = "rule-prompt-saved";
export type ReviewRequest = {
  domain: import("./workspace").Domain;
  token: string;
  open?: boolean;
};
export function requestPromptReview(
  domain: ReviewRequest["domain"],
  token: string,
  open?: boolean,
) {
  window.dispatchEvent(
    new CustomEvent<ReviewRequest>(reviewEvent, {
      detail: { domain, token, open },
    }),
  );
}

// Explicit AI actions retain their own editable instructions. A plain
// action consumes the trigger unchanged, without scheduling a model call.
function actionWithoutSharedPrompt(
  action: RuleAction,
  { scope, historyLimit, context, skipUnchanged }: PromptSettings,
): RuleAction {
  if (action.transform?.prompt.trim()) return action;
  const format = requiredOutput(action);
  const defaults = {
    contacts: commandPrompts["contacts.extract"],
    invitation: commandPrompts["calendars.invite"],
    task: taskPrompt,
  };
  const prompt = format
    ? defaults[format]
    : promptFields([action]).length
      ? "Keep the original title and text. Extract only the requested fields from the supplied information. Leave unknown values empty."
      : undefined;
  if (!prompt)
    return action.transform ? { ...action, transform: undefined } : action;
  return {
    ...action,
    transform: { format, prompt, scope, historyLimit, context, skipUnchanged },
  };
}
