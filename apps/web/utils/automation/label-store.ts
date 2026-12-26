import { syncTrigger } from "./trigger-logic";
import { listensFor } from "./trigger-logic";
import type { Workflow } from "./workspace";
import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { withFileLock } from "@/utils/storage/files.mjs";
import { createHash } from "node:crypto";
import { SafeError } from "@/utils/error";
import {
  defaultRules,
  type LocalRule,
  type RuleDomain,
  type RuleSettings,
} from "./local-rules";
import {
  composeLabels,
  withLabelChoices,
  labelGroups,
  labelKey,
  type LabelGroups,
} from "./rule-labels";
import {
  getWorkflows,
  labelRulesFor,
  type WorkflowConfig,
} from "./workspace-store";

export function path(userId: string, domain: RuleDomain) {
  if (
    userId !==
    (process.env.LOCAL_BEEPER_OWNER_ID || process.env.LOCAL_AGENTS_OWNER_ID)
  )
    throw new SafeError(
      "Automations are available only to this installation's owner.",
    );
  return userDataFile("automation", userId, `-${domain}`);
}
type SnapshotState = RuleSettings & { config: WorkflowConfig };

// Compatibility view for older clients and the existing Chat actions. Rule
// definitions themselves are read and saved only in the workflow book.
export function projection(source: Workflow): LocalRule {
  const rule = withLabelChoices(source);
  const [first, ...more] = rule.actions;
  const label =
    first.kind === `${rule.trigger.split(".")[0]}.label` &&
    !first.target &&
    !first.transform;
  const steps = label ? more : rule.actions;
  const exclusiveGroup = label ? first.exclusiveGroup : rule.exclusiveGroup;
  return {
    id: rule.id,
    name: rule.name,
    enabled: rule.enabled,
    condition: rule.prompt ?? "",
    ...(rule.cooldownMs && { cooldownMs: rule.cooldownMs }),
    matchPolicy: rule.matchPolicy,
    ...(exclusiveGroup !== undefined && { exclusiveGroup }),
    ...(label && first.labelGroup && { labelGroup: first.labelGroup }),
    label: label ? (first.label ?? "") : "",
    action: label ? "label" : "actions",
    ...(steps.length && { steps }),
  };
}
export async function read(
  userId: string,
  domain: RuleDomain,
): Promise<SnapshotState> {
  const [state, config] = await Promise.all([
    readState(userId, domain),
    getWorkflows(userId, domain),
  ]);
  const revision = config.syncRevision ?? "initial";
  if (state.revision !== revision) {
    state.retryAt = 0;
    state.lastError = undefined;
  }
  return {
    ...state,
    config,
    revision,
    enabled: config.enabled && !config.syncPaused,
    rules: config.rules
      .filter((r) => listensFor(r, syncTrigger(domain)))
      .map(projection),
    activeSince: config.since,
  };
}
async function readState(
  userId: string,
  domain: RuleDomain,
): Promise<RuleSettings> {
  return (
    (await readEncryptedJson<RuleSettings>(path(userId, domain), {
      allowLegacy: true,
    })) ?? {
      revision: "initial",
      enabled: true,
      rules: defaultRules(domain),
      history: [],
      results: {},
      retryAt: 0,
    }
  );
}
export async function labelLookup(userId: string, domain: RuleDomain) {
  const state = await readState(userId, domain);
  return (itemId: string) => labelsForItem(state, itemId);
}
export async function update<T>(
  userId: string,
  domain: RuleDomain,
  change: (state: SnapshotState) => Promise<T>,
) {
  const key = path(userId, domain);
  return withFileLock(key, async () => {
    const state = await read(userId, domain);
    const result = await change(state);
    const { config, rules, activeSince, ...cache } = state;
    await writeEncryptedJson(key, cache);
    return result;
  });
}
function assignmentKey(itemId: string) {
  return createHash("sha256").update(itemId).digest("hex");
}

// The classifier snapshot records this run's evidence. Applied labels persist
// separately so a later, unrelated match cannot erase the rest of the set.
export function labelsForItem(state: RuleSettings, itemId: string) {
  const assigned = state.assignedLabels?.[assignmentKey(itemId)];
  if (assigned) return [assigned].flat();
  const result = state.results[itemId];
  return result?.labels ?? (result?.label ? [result.label] : []);
}

export function applyLabels(
  state: RuleSettings,
  itemId: string,
  labels: readonly string[],
  groups: LabelGroups,
  change: { event?: string } | { observedAt: number },
) {
  if (!labels.length) return;
  const key = assignmentKey(itemId);
  const previous = labelsForItem(state, itemId);
  state.assignedLabels ??= {};
  state.assignmentEvents ??= {};
  state.assignedAt ??= {};
  const {
    assignedLabels: assignments,
    assignmentEvents: events,
    assignedAt,
  } = state;
  const prediction = "observedAt" in change;
  // A write during a prediction protects only its own group. Older stores
  // have one time for the entire set, which applies to all prior entries.
  const prior = assignedAt[key];
  const times = new Map<string, number>(
    typeof prior === "number"
      ? previous.map((name) => [labelKey(name), prior] as const)
      : prior,
  );
  const protectedLabels = prediction
    ? previous.filter(
        (name) => (times.get(labelKey(name)) ?? -1) >= change.observedAt,
      )
    : [];
  const continuing =
    !prediction && change.event && change.event === events[key];
  const next = continuing
    ? composeLabels(groups, labels, previous)
    : composeLabels(groups, previous, labels, protectedLabels);
  delete assignments[key];
  assignments[key] = next;
  if (!prediction && change.event) events[key] = change.event;
  else if (!protectedLabels.length) delete events[key];
  if (!prediction)
    for (const name of labels) times.set(labelKey(name), Date.now());
  const retained = next.flatMap((name) => {
    const id = labelKey(name);
    const at = times.get(id);
    return at !== undefined && (!prediction || at >= change.observedAt)
      ? [[id, at] as [string, number]]
      : [];
  });
  if (retained.length) assignedAt[key] = retained;
  else delete assignedAt[key];
}

export function trimAssignments(state: RuleSettings) {
  const keys = Object.keys(state.assignedLabels ?? {});
  for (let i = 0; i < keys.length - 10_000; i++) {
    delete state.assignedLabels?.[keys[i]];
    delete state.assignmentEvents?.[keys[i]];
    delete state.assignedAt?.[keys[i]];
  }
}

export async function assignRuleLabel(
  userId: string,
  domain: RuleDomain,
  itemId: string,
  label: string,
  event?: string,
) {
  return update(userId, domain, async (state) => {
    const rules = await labelRulesFor(userId, domain, state.config);
    applyLabels(state, itemId, [label], labelGroups(rules, domain, itemId), {
      event,
    });
    trimAssignments(state);
  });
}
