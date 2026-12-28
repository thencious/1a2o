import "server-only";
import { z } from "zod";
import { isLabelAction } from "./rule-labels";
import { withIncomingScope } from "./mail-workflows";
import {
  triggerExpression,
  triggerGroups,
  listensForSync,
} from "./trigger-logic";
import { timerSpec } from "./timers";
import { withTimer } from "./examples";
import { SafeError } from "@/utils/error";
import { boundTrigger, manualTrigger, textTrigger } from "./activation";
import { resetApprovals, type EditorRule } from "./rule-editor";
import type { RuleFunction } from "./operation-service";
import { defaultInputs } from "./operation-fields";
import { templatePattern } from "./operation-input";
import { draftInstructions } from "./draft-instructions";
import { ruleCompletion } from "./rule-completion";
import {
  canonicalBinding,
  newAction,
  ruleAction,
  triggerDomain,
  triggerProblem,
  triggersAgentLoop,
  workflowSchema,
  type Workflow,
} from "./workspace";

// Drafts can be incomplete until the user chooses destinations in the editor.
// Only allow editable content, never approval flags, saved IDs or integration arguments.
const misplaced = {
  prompt: z.never().optional(),
  filters: z.never().optional(),
  orTriggers: z.never().optional(),
  schedule: z.never().optional(),
  condition: z.never().optional(),
  conditions: z.never().optional(),
};
// The model may explicitly say "all". Both prompt locations persist an
// unbounded thread as an explicit thread with no count.
function normalizeContext(input: unknown) {
  if (!input || typeof input !== "object" || !("historyLimit" in input))
    return input;
  const { historyLimit, ...rest } = input;
  // A single current item has no history selector. Other incompatible
  // counts must still fail validation rather than silently shrinking scope.
  if ("scope" in rest && rest.scope === "item" && historyLimit === 1)
    return rest;
  if (historyLimit !== "all") return input;
  if (
    "scope" in rest &&
    workflowSchema.shape.scope.safeParse(rest.scope).data !== "thread"
  )
    throw new SafeError(
      "Only a thread can supply its entire history. Choose a number of previews for a tab.",
    );
  return { ...rest, scope: "thread" };
}
const proposedAction = ruleAction
  .pick({
    kind: true,
    title: true,
    text: true,
    label: true,
    labelGroup: true,
    exclusiveGroup: true,
    requirePrevious: true,
    minutes: true,
    duration: true,
    value: true,
    priority: true,
    context: true,
    limit: true,
    fallback: true,
    recipient: true,
    cc: true,
    bcc: true,
    url: true,
    replaceManual: true,
    fromPrompt: true,
    includeProfiles: true,
    threadDraft: true,
  })
  .extend({
    // Losing a misplaced condition would turn a conditional rule into an
    // unconditional write. Discard untrusted IDs and approvals as before.
    ...misplaced,
    transform: z
      .preprocess(normalizeContext, ruleAction.shape.transform)
      .optional(),
    timer: timerSpec.omit({ id: true }).optional(),
    operation: z
      .object({
        name: z.string().max(120),
        input: z.record(z.string(), z.unknown()).optional(),
      })
      .optional(),
  })
  .strip();
const fields = workflowSchema.shape;
// Only a bare event may inherit the primary filters. An explicit filter
// group (or any unknown condition) must pass the full workflow validator.
const sharedEvent = z.strictObject({ trigger: fields.trigger });
const proposal = z.object({
  condition: z.never().optional(),
  conditions: z.never().optional(),
  name: fields.name,
  trigger: fields.trigger,
  cooldownMs: fields.cooldownMs,
  orTriggers: z.preprocess(
    (value) =>
      Array.isArray(value)
        ? value.map(
            (event) => sharedEvent.safeParse(event).data?.trigger ?? event,
          )
        : value,
    fields.orTriggers,
  ),
  command: fields.command,
  arguments: fields.arguments,
  schedule: timerSpec.omit({ id: true, name: true }).optional(),
  filters: fields.filters.max(8).default([]),
  prompt: fields.prompt,
  exclusiveGroup: fields.exclusiveGroup,
  format: fields.format,
  scope: fields.scope,
  skipUnchanged: fields.skipUnchanged,
  historyLimit: fields.historyLimit,
  context: fields.context,
  actions: z.array(proposedAction).min(1).max(8),
});

export async function draftWorkspaceRule(
  userId: string,
  prompt: string,
  functions: RuleFunction[] = [],
): Promise<EditorRule> {
  const result = await ruleCompletion(userId, {
    feature: "Prompt to rules",
    system: draftInstructions(functions),
    input: { request: prompt },
    maxTokens: 4096,
  });
  const parsed = proposal.safeParse(normalizeContext(result));
  if (!parsed.success) {
    throw new SafeError(
      "Could not draft this automation. Describe what should start it and what should happen next.",
    );
  }
  const draft = parsed.data;
  const { trigger } = draft;
  const domain = triggerDomain(trigger);
  const manual = manualTrigger(trigger);
  if (!boundTrigger(trigger) && (draft.command?.trim() || draft.arguments))
    throw new SafeError(
      "The proposed trigger would ignore your command. Specify a hotkey or typed phrase and try again.",
    );
  const problem = triggerProblem(draft);
  if (problem) throw new SafeError(problem);
  const groups = triggerGroups(draft);
  if (groups.reduce((n, g) => n + g.filters.length, 0) > 8)
    throw new SafeError("Use up to eight conditions when drafting with AI.");
  if (draft.actions.some(({ kind }) => triggersAgentLoop(kind, domain, manual)))
    throw new SafeError(
      "Automatic agent events can draft a command. Use a manual trigger to send it.",
    );
  const actions = draft.actions.map((action) => {
    if (
      (action.kind === "tasks.remind" || action.kind === "tasks.urgent") &&
      action.minutes
    ) {
      throw new SafeError(
        "The draft would run immediately. Describe when the timer should fire relative to the deadline.",
      );
    }
    for (const value of [action.title, action.text]) {
      if (!value) continue;
      // A model-created placeholder that expand() cannot fill would reach
      // the actual message. Keep literal templates the user supplied.
      const unbound = value.replace(templatePattern, "");
      for (const [field] of unbound.matchAll(/\{[a-zA-Z][\w.]*\}/g)) {
        if (!prompt.includes(field))
          throw new SafeError(
            `The draft used an unavailable field ${field}. Describe what should go there and try again.`,
          );
      }
    }
    for (const key of ["recipient", "cc", "bcc", "url"] as const) {
      const value = action[key];
      if (value && value !== "{email}" && !prompt.includes(value))
        delete action[key];
    }
    const {
      operation,
      timer,
      labelGroup,
      exclusiveGroup = labelGroup ? null : draft.exclusiveGroup,
      ...step
    } = action;
    const result = { ...newAction(action.kind), ...step };
    // Accept older model responses, but never let a group on the proposal
    // silently govern other actions in the draft.
    if (isLabelAction(action)) {
      if (labelGroup && exclusiveGroup)
        throw new SafeError("Choose one label group for each action.");
      if (labelGroup) result.labelGroup = labelGroup;
      if (exclusiveGroup !== undefined) result.exclusiveGroup = exclusiveGroup;
    }
    if (result.threadDraft) result.text = undefined;
    if (
      !step.transform &&
      draft.format &&
      draft.format === result.transform?.format
    )
      result.transform = undefined;
    if (step.kind === "general.timer" && timer)
      result.timer = { ...timer, id: crypto.randomUUID() };
    if (step.kind === "general.operation" && operation) {
      const fn = functions.find((f) => f.name === operation.name);
      if (!fn)
        throw new SafeError(
          "The suggested app function is unavailable. Try a different description.",
        );
      const input = defaultInputs(fn, domain);
      for (const { key, options } of fn.fields) {
        const value = operation.input?.[key];
        if (
          value === undefined ||
          /^(?:id|target|.*Id|settings|fields|revision|etag|guests|attachment|mentions)$/i.test(
            key,
          )
        )
          continue;
        if (
          typeof value === "boolean" ||
          typeof value === "number" ||
          (typeof value === "string" &&
            (options?.includes(value) ||
              prompt.includes(value) ||
              /^\{[a-zA-Z][\w.]*\}$/.test(value)))
        )
          input[key] = value;
      }
      result.operation = { name: fn.name, input: JSON.stringify(input) };
    }
    return result;
  });

  const rule: Workflow = {
    id: crypto.randomUUID(),
    enabled: true,
    name: draft.name,
    ...triggerExpression(
      groups.map((g) =>
        g.trigger === "mail.inbox"
          ? { ...g, filters: withIncomingScope(g.filters) }
          : g,
      ),
    ),
    actions: resetApprovals(actions),
    ...(!manual &&
      !!draft.prompt?.trim() &&
      (listensForSync(draft) || trigger === "mail.inbox") && {
        matchPolicy: "all" as const,
      }),
    ...(draft.scope && { scope: draft.scope }),
    ...(draft.cooldownMs && { cooldownMs: draft.cooldownMs }),
    ...(draft.skipUnchanged && { skipUnchanged: true }),
    ...(draft.historyLimit !== undefined && {
      historyLimit: draft.historyLimit,
    }),
    ...(draft.context?.length && { context: draft.context }),
    ...(boundTrigger(trigger) && { command: draft.command }),
    ...(textTrigger(trigger) && { arguments: draft.arguments }),
    ...(draft.prompt && {
      prompt: draft.prompt,
      format: draft.format,
    }),
  };
  if (draft.schedule) return withTimer(canonicalBinding(rule), draft.schedule);
  return canonicalBinding(rule);
}
