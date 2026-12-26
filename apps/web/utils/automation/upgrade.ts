import { oneDay } from "./cooldown";
import { matchHistorySize } from "./prompt-scope";
import { syncTrigger, triggerGroups, triggerExpression } from "./trigger-logic";
import { replyPrompt, commandPrompts } from "@/utils/messages/command-prompts";
import { needsApproval } from "./action-catalog";
import { exclusiveInstruction } from "./rule-priority";
import {
  defaultRules,
  compactLabel,
  unmatchedCondition,
  type LocalRule,
  type RuleDomain,
} from "./local-rules";
import type { TaskRule } from "@/utils/todo/task-rules";
import { confirmedTaskRule, taskCalendarRule } from "./task-workflows";
import { timerPair } from "./timers";
import { boundTrigger } from "./activation";
import {
  taskPrompt,
  triggerDomain,
  newAction,
  type Domain,
  type RuleAction,
  type Workflow,
} from "./workspace";

// Upgrade on read. Existing rule IDs, ledger keys, timing and the ordering of
// steps stay intact, so changing versions cannot replay an old action.
type StoredAction = Omit<RuleAction, "kind"> & { kind: string };
export function upgradeAction(
  action: StoredAction,
  legacyWorkflow = false,
): RuleAction {
  if (
    action.kind === "contacts.extract" ||
    (action.kind === "calendars.invite" &&
      (action.limit || action.text !== undefined))
  ) {
    const contacts = action.kind === "contacts.extract";
    const transform: RuleAction["transform"] = {
      prompt:
        action.text?.trim() ||
        commandPrompts[contacts ? "contacts.extract" : "calendars.invite"],
      historyLimit: action.limit ?? (contacts ? 100 : 50),
      format: contacts ? "contacts" : "invitation",
    };
    return contacts
      ? {
          kind: "contacts.save",
          fromPrompt: true,
          includeProfiles: true,
          target: action.target,
          transform,
        }
      : {
          kind: "calendars.invite",
          target: action.target,
          fallback: action.fallback,
          transform,
        };
  }
  if (
    (action.kind === "tasks.analyze" ||
      (legacyWorkflow &&
        ["tasks.instruction", "tasks.estimate", "tasks.tomorrow"].includes(
          action.kind,
        ))) &&
    !action.transform
  )
    return {
      ...(action as RuleAction),
      transform: { format: "task", prompt: taskPrompt, skipUnchanged: true },
    };
  if (action.kind === "tasks.followup")
    return { ...action, kind: "tasks.create" };
  if (action.kind !== "messages.reply") return action as RuleAction;
  return {
    kind: "messages.text",
    target: action.target,
    text: "{text}",
    transform: {
      prompt: action.text?.trim() || replyPrompt,
      historyLimit: action.limit ?? 50,
    },
  };
}

export function upgradeRule(stored: {
  actions: StoredAction[];
  trigger: string;
  prompt?: string;
}): Workflow {
  const rule = upgradePrompt(
    triggerDomain(stored.trigger as Workflow["trigger"]),
    stored as OldPrompt,
  );
  const [only] = stored.actions;
  if (
    only?.kind === "tasks.analyze" &&
    !only.target &&
    stored.trigger.startsWith("tasks.") &&
    stored.actions.length === 1 &&
    !only.transform &&
    !rule.prompt?.trim() &&
    !rule.format
  )
    return {
      ...rule,
      prompt: taskPrompt,
      promptSteps: ["write"],
      format: "task",
    };

  if (
    stored.actions.length === 1 &&
    (only.kind === "contacts.extract" ||
      (only.kind === "calendars.invite" &&
        (only.limit || only.text !== undefined)))
  ) {
    const binding =
      rule.trigger.endsWith(".command") && rule.arguments === undefined
        ? { arguments: false }
        : {};
    const { transform, ...action } = upgradeAction(only);
    if (
      transform &&
      !rule.prompt?.trim() &&
      !only.target &&
      rule.trigger.startsWith("messages.")
    )
      return {
        ...rule,
        ...binding,
        ...transform,
        promptSteps: ["write"],
        actions: [action],
      };
    return { ...rule, ...binding, actions: [{ ...action, transform }] };
  }
  if (
    only?.kind === "messages.reply" &&
    stored.actions.length === 1 &&
    !only.target &&
    !stored.prompt?.trim() &&
    rule.trigger.startsWith("messages.")
  ) {
    return {
      ...rule,
      promptSteps: ["write"],
      prompt: only.text?.trim() || replyPrompt,
      historyLimit: only.limit ?? 50,
      actions: [
        newAction(
          boundTrigger(rule.trigger) ? "general.input" : "messages.text",
        ),
      ],
    };
  }
  return {
    ...rule,
    actions: stored.actions.map((a) =>
      (rule.format === "task" || rule.trigger === "tasks.analysis") &&
      a.kind.startsWith("tasks.")
        ? (a as RuleAction)
        : upgradeAction(a, true),
    ),
  };
}

// Version 8 inferred late delivery for an untransformed urgency change
// on the originating task. Materialize that preference once, at any position.
export function upgradeLateDelivery(rule: Workflow): Workflow {
  if (rule.trigger !== "tasks.timer") return rule;
  const actions = rule.actions.map((action) =>
    action.kind === "tasks.urgent" &&
    !action.target &&
    !action.transform &&
    action.runLate === undefined
      ? { ...action, runLate: true }
      : action,
  );
  return actions.some((action, i) => action !== rule.actions[i])
    ? { ...rule, actions }
    : rule;
}

// Existing offsets belonged to triggers. Preserve the listener's filters,
// prompt and steps, and provide a separate editable producer for the timer.
export function upgradeTiming(stored: Workflow): Workflow[] {
  const { minutes, ...rule } = stored as Workflow & { minutes?: number };
  const trigger: string = rule.trigger;
  if (
    trigger !== "tasks.due" &&
    trigger !== "calendars.starts" &&
    trigger !== "calendars.ends"
  )
    return [rule];
  const end = trigger === "calendars.ends";
  return timerPair(
    {
      ...rule,
      trigger:
        trigger === "tasks.due" ? "tasks.scheduled" : "calendars.scheduled",
    },
    {
      anchor: end ? "end" : "start",
      offset: (end ? 1 : -1) * (minutes ?? 0),
      late: "skip",
    },
  );
}

export function taskWorkflows(legacy: TaskRule[]) {
  const rules: Workflow[] = [];
  for (const rule of legacy) {
    if (rule.action === "analyze") rules.push(confirmedTaskRule(rule));
    if (rule.action === "timed" || rule.action === "all_day")
      rules.push(
        taskCalendarRule(rule, rule.action === "timed" ? "Timed" : "All day"),
      );
  }
  return [...rules, ...taskTimers(legacy)];
}

// Convert legacy values exactly once at the rule book boundary. No delivery
// code needs to know which rule or offset originally produced the timer.
function taskTimers(legacy: TaskRule[]): Workflow[] {
  const active = new Set<string>();
  return legacy.flatMap((r) => {
    if (r.action !== "urgent" && r.action !== "remind") return [];
    const enabled = r.enabled && !active.has(r.action);
    if (enabled) active.add(r.action);
    const urgent = r.action === "urgent";
    const rules = timerPair(
      {
        id: r.id,
        name: r.name,
        enabled,
        trigger: "tasks.scheduled",
        actions: [{ kind: urgent ? "tasks.urgent" : "tasks.remind" }],
        filters: [],
      },
      {
        anchor: "start",
        offset: r.value ? -(urgent ? r.value * 60 : r.value) : 0,
        estimate: urgent || r.value === 0,
      },
      undefined,
      r.id === "urgent" ? "Urgency" : r.id === "remind" ? "Start work" : r.name,
    );
    return rules.map(upgradeLateDelivery);
  });
}

// Legacy label definitions had an implicit first action. Preserve numbered
// references between their old steps when inserting it in the pipeline.
export function synchronizedRule(
  domain: RuleDomain,
  rule: LocalRule,
  legacy = false,
): Workflow {
  const label = rule.action === "label";
  const steps =
    rule.steps?.map((step) => (legacy ? upgradeAction(step, true) : step)) ??
    [];
  const actions: RuleAction[] = label
    ? [
        legacy
          ? { kind: `${domain}.label`, label: rule.label }
          : compactLabel(domain, rule),
      ]
    : [];
  for (const action of steps) {
    if (!label || !legacy) actions.push(action);
    else
      actions.push(
        JSON.parse(
          JSON.stringify(action).replace(
            /\{steps\.(\d+)(?=[.}])/g,
            (_, index) => `{steps.${Number(index) + 1}`,
          ),
        ),
      );
  }
  const result: Workflow = {
    id: rule.id,
    name: rule.name,
    enabled: rule.enabled,
    trigger: syncTrigger(domain),
    ...(rule.cooldownMs !== undefined
      ? { cooldownMs: rule.cooldownMs }
      : legacy && domain === "messages"
        ? { cooldownMs: oneDay }
        : {}),
    ...(legacy &&
      domain === "messages" &&
      rule.condition.trim() && {
        scope: "thread" as const,
        historyLimit: matchHistorySize,
      }),
    filters: [],
    promptSteps: rule.condition.trim() ? ["match"] : undefined,
    matchPolicy: rule.matchPolicy ?? "all",
    ...((legacy || !label) &&
      rule.exclusiveGroup !== undefined && {
        exclusiveGroup: rule.exclusiveGroup,
      }),
    prompt: rule.condition,
    actions,
  };
  return legacy && !rule.matchPolicy
    ? upgradeMatchingRule(domain, result)
    : result;
}

function upgradeMatchingRule(domain: Domain, rule: Workflow): Workflow {
  const original = (domain === "messages" ? defaultRules(domain) : []).find(
    (d) =>
      d.id === rule.id &&
      d.name === rule.name &&
      (rule.trigger === "messages.received" ||
        legacyMessageEvent(rule.trigger)) &&
      rule.actions.length === 1 &&
      rule.actions[0].kind === "messages.label" &&
      rule.actions[0].label === d.label &&
      !rule.actions[0].target &&
      !rule.actions[0].transform &&
      !rule.filters.length &&
      (d.condition === rule.prompt ||
        (d.condition === unmatchedCondition &&
          rule.prompt ===
            "Fallback: use only when none of the preceding enabled rules matches or context is insufficient.")),
  );
  // An old installation could already contain intentionally exclusive
  // rules. Only change the original built-in label definitions.
  return {
    ...rule,
    promptSteps: (original?.condition ?? rule.prompt)?.trim()
      ? ["match"]
      : undefined,
    matchPolicy: original?.matchPolicy ?? "first",
    prompt: original?.condition ?? rule.prompt,
  };
}

type OldPrompt = Workflow & {
  promptMode?: string;
  promptReview?: NonNullable<Workflow["promptReview"]> & { suggested?: string };
};

// Keep saved choices and pending reviews intact without asking AI about old
// rules or changing activation timestamps.
export function upgradePrompt(domain: Domain, stored: OldPrompt): Workflow {
  const { promptMode, promptReview, ...rule } = stored;
  if (promptMode === "first") return upgradeMatchingRule(domain, rule);
  const mode = promptReview?.suggested ?? promptMode;
  if (
    !rule.prompt?.trim() ||
    (promptReview && promptReview.state !== "confirm")
  )
    rule.promptSteps = undefined;
  else if (!rule.promptSteps)
    rule.promptSteps =
      mode === "both"
        ? ["match", "write"]
        : [mode === "write" ? "write" : "match"];
  if (!promptReview) return rule;
  const { suggested, ...review } = promptReview;
  return { ...rule, promptReview: review };
}

// Former explicit order choices must survive editing the prompt. Preserve
// IDs, activation times and history, including renamed or disabled categories.
export function upgradeMatchingPrompt(rule: Workflow): Workflow {
  const previous: string | undefined = rule.matchPolicy;
  const prompt = rule.prompt?.trim() ?? "";
  if (
    previous === "first" &&
    prompt &&
    !prompt.endsWith(exclusiveInstruction)
  ) {
    const explicit = `${prompt}\n\n${exclusiveInstruction}`;
    return explicit.length <= 8000 ? { ...rule, prompt: explicit } : rule;
  }
  if (previous !== "fallback") return rule;
  const text = [prompt, unmatchedCondition].filter(Boolean).join("\n\n");
  const updated: Workflow = {
    ...rule,
    matchPolicy: "all",
    prompt: text,
    promptSteps: rule.promptSteps?.includes("write")
      ? ["match", "write"]
      : ["match"],
  };
  if (text.length > 8000)
    return {
      ...updated,
      prompt,
      enabled: false,
      promptSteps: undefined,
      promptReview: {
        state: "unclear",
        question:
          "Which items should this automation cover when no other category fits? Shorten the prompt to include this condition.",
        token: crypto.randomUUID(),
        enable: rule.promptReview?.enable ?? rule.enabled,
      },
    };
  if (rule.promptReview && rule.promptReview.state !== "confirm")
    return { ...updated, promptSteps: undefined };
  if (rule.enabled && rule.actions.some((a) => needsApproval(a.kind)))
    return {
      ...updated,
      enabled: false,
      promptReview: {
        state: "confirm",
        token: crypto.randomUUID(),
        enable: true,
      },
    };
  return updated;
}

// Only persisted workspaces can contain this old event. Normalize every OR
// branch before the rule reaches either the editor or the dispatcher.
export function legacyMessageEvent(trigger: string) {
  return trigger === "messages.synced";
}
export function upgradeMessageTrigger(rule: Workflow): Workflow {
  const groups = triggerGroups(rule);
  if (!groups.some((g) => legacyMessageEvent(g.trigger))) {
    // Earlier per-message checks read just the incoming message.
    return rule.trigger === "messages.received" &&
      rule.matchPolicy &&
      rule.promptSteps?.includes("match") &&
      !rule.scope &&
      rule.historyLimit === undefined
      ? { ...rule, scope: "item" }
      : rule;
  }
  const both = groups.some((g) => g.trigger === "messages.received");
  const normalized = groups.map((g) =>
    legacyMessageEvent(g.trigger)
      ? { ...g, trigger: "messages.received" as const }
      : g,
  );
  const broad = normalized.find(
    (g) => g.trigger === "messages.received" && !g.filters.length,
  );
  const seen = new Set<string>();
  const unique = normalized.filter((g) => {
    if (broad && g.trigger === "messages.received" && g !== broad) return false;
    const key = JSON.stringify(g);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    ...rule,
    ...triggerExpression(unique),
    // A rule already listening on every message stays unlimited.
    ...(!both && rule.cooldownMs === undefined && { cooldownMs: oneDay }),
    ...(!rule.scope &&
      rule.historyLimit === undefined &&
      rule.promptSteps?.includes("match") &&
      rule.format !== "contacts" &&
      rule.format !== "invitation" && {
        scope: "thread" as const,
        historyLimit: matchHistorySize,
      }),
  };
}
