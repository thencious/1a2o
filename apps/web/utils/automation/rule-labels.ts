import {
  allLabels,
  groupKey,
  groupName,
  type RulePriority,
} from "./rule-priority";
import { dependsOnMissing } from "./operation-input";
import type { RuleAction, RuleEvent, Workflow } from "./workspace";

export type LabelDomain = "mail" | "messages" | "calendars";
type Membership = RulePriority &
  Pick<Workflow, "actions" | "mailboxId" | "timerId">;
type Group = { group: string; exclusive: boolean };
type Claim = Group & { destination: string };
export type LabelGroups = ReadonlyMap<string, Group & { label: string }>;

export function isLabelAction(action: Pick<RuleAction, "kind">) {
  return action.kind.endsWith(".label");
}

export function labelKey(label: string) {
  return label.trim().normalize("NFKC").toLowerCase();
}

const allKey = labelKey(allLabels);
const ungrouped: Group = { group: allKey, exclusive: false };

// The original exclusiveGroup field also encodes an explicit opt-out (null).
// A plain group keeps its name separately when the checkbox is unchecked.
export function labelPriority(
  rule: RulePriority,
  action: RuleAction,
): RulePriority {
  return {
    matchPolicy: rule.matchPolicy,
    exclusiveGroup:
      action.labelGroup !== undefined
        ? null
        : action.exclusiveGroup === undefined
          ? rule.exclusiveGroup
          : action.exclusiveGroup,
  };
}

export function labelChoice(rule: RulePriority, action: RuleAction) {
  const priority = labelPriority(rule, action);
  // Preserve whitespace and partial edits until validation on save.
  const name = priority.exclusiveGroup ?? groupName(priority);
  return {
    name: name ?? action.labelGroup ?? allLabels,
    exclusive: name !== undefined,
  };
}

export function labelFields(name: string, exclusive: boolean) {
  return {
    exclusiveGroup: exclusive ? name : null,
    labelGroup: exclusive ? undefined : name,
  };
}

function membership(rule: RulePriority, action: RuleAction): Group {
  const { name, exclusive } = labelChoice(rule, action);
  return { group: groupKey({ exclusiveGroup: name }) ?? allKey, exclusive };
}

export function isAllExclusive(value: Group | undefined) {
  return value?.exclusive === true && value.group === allKey;
}

// The same conflict test governs validation, scheduling and replacement.
// Unchecked members coexist, until a checked member wins their group.
export function competingLabels(a: Group, b: Group) {
  return (
    isAllExclusive(a) ||
    isAllExclusive(b) ||
    (a.group === b.group && (a.exclusive || b.exclusive))
  );
}

// Older books stored one explicit choice on the whole rule. Distribute it
// before editing so a replacement action cannot inherit a removed label.
export function withLabelChoices<T extends Membership>(rule: T): T {
  if (rule.exclusiveGroup === undefined || !rule.actions.some(isLabelAction))
    return rule;
  const { exclusiveGroup, ...base } = rule;
  const first = rule.actions.findIndex(isLabelAction);
  // A previously exclusive chain only ran after its label won. Preserve
  // that on existing chains as an ordinary, editable link between actions.
  const actions = rule.actions.map((action, index) => {
    if (
      isLabelAction(action) &&
      action.exclusiveGroup === undefined &&
      action.labelGroup === undefined
    )
      return { ...action, exclusiveGroup };
    if (
      exclusiveGroup &&
      index > first &&
      !isLabelAction(action) &&
      action.requirePrevious === undefined
    )
      return { ...action, requirePrevious: true };
    return action;
  });
  return { ...base, actions } as T;
}

export function labelGroupNames(rule: Membership) {
  return rule.actions.flatMap((action) => {
    if (!isLabelAction(action)) return [];
    const name = action.labelGroup ?? groupName(labelPriority(rule, action));
    return name ? [name] : [];
  });
}

// Mail labels are shared by the account. Message and calendar labels are
// attached to individual destinations. A timer inherits its source mailbox.
function destinations(rules: readonly Membership[]) {
  const setters = new Map<string, Membership>();
  for (const r of rules)
    for (const a of r.actions) if (a.timer) setters.set(a.timer.id, r);
  return (rule: Membership, action: RuleAction) => {
    if (action.target || action.kind !== "mail.label") return action.target;
    let parent: Membership | undefined = rule;
    for (let left = setters.size; parent?.timerId && left > 0; left--)
      parent = setters.get(parent.timerId);
    return parent?.mailboxId;
  };
}

export function labelClaim(
  rule: Membership,
  action: RuleAction,
  item?: Partial<RuleEvent>,
): Claim | undefined {
  if (!isLabelAction(action)) return;
  const target =
    action.target ||
    (action.kind === "mail.label"
      ? (rule.mailboxId ?? item?.mailboxId)
      : action.kind === "messages.label"
        ? (item?.chatId ?? item?.itemId)
        : item?.itemId);
  const message =
    action.kind === "mail.label"
      ? action.messageId || item?.messageId || item?.itemId
      : undefined;
  return {
    destination: JSON.stringify([action.kind, target, message]),
    ...membership(rule, action),
  };
}

export function ruleGroupProblem(rule: Membership) {
  if (rule.actions.length < 2) return;
  const labels: (Claim & { label: string })[] = [];
  for (const action of rule.actions) {
    if (!action.label) continue;
    const claim = labelClaim(rule, action);
    if (!claim) continue;
    const label = labelKey(action.label);
    const conflict = labels.find(
      (prior) =>
        prior.destination === claim.destination &&
        prior.label !== label &&
        competingLabels(prior, claim),
    );
    if (conflict) {
      if (isAllExclusive(conflict) || isAllExclusive(claim))
        return "An exclusive label in All must be the only label on this item. Uncheck Exclusive within group or remove the other label action.";
      return "Choose only one label per exclusive group on the same item. Assign the other label to another group or make it non-exclusive.";
    }
    labels.push({ ...claim, label });
  }
}

type Step = {
  index: number;
  order: number;
  hit: boolean | undefined;
  claim?: Claim;
  dependencies: Step[];
};

// Evaluate conditions once. An exclusive All assignment has a wider scope
// than a named one. Within a scope the first eligible rule wins. Dependencies
// use original step numbers, even after an earlier action has been omitted.
export function selectRuleActions<T extends Membership & { id: string }>(
  rules: readonly T[],
  decision: (rule: T) => boolean | undefined,
  item: Partial<RuleEvent>,
  available?: (action: RuleAction) => boolean,
) {
  const chosen = new Map<string, Set<number>>();
  const pending: T[] = [];
  const plans = new Map<T, Step[]>();
  const exclusive = new Map<string, Step[]>();
  const seen = new Set<string>();
  let order = 0;
  for (const source of rules) {
    if (seen.has(source.id)) continue;
    seen.add(source.id);
    const rule = withLabelChoices(source);
    const hit = decision(source);
    if (hit === false) continue;
    const steps: Step[] = [];
    plans.set(source, steps);
    // Only label assignments claim a group. Independent actions run on
    // every match, including older rules with a whole-rule priority hint.
    for (const [index, action] of rule.actions.entries()) {
      const claim = labelClaim(rule, action, item);
      const step: Step = {
        index,
        order: order++,
        claim,
        hit: available && !available(action) ? false : hit,
        dependencies: steps.filter((s) =>
          dependsOnMissing(action, index, new Set([s.index])),
        ),
      };
      steps.push(step);
      if (claim?.exclusive) {
        const peers = exclusive.get(claim.destination) ?? [];
        peers.push(step);
        exclusive.set(claim.destination, peers);
      }
    }
  }

  const eligible = new Map<Step, boolean | undefined>();
  function candidate(step: Step): boolean | undefined {
    if (eligible.has(step)) return eligible.get(step);
    let result = step.hit;
    // Cross-target chains may refer back to a competing assignment. Reserve
    // the earlier claim while resolving its inputs to break such a cycle.
    eligible.set(step, result);
    for (const prior of step.dependencies) {
      if (result === false) break;
      const input = selected(prior);
      if (input !== true) result = input;
    }
    eligible.set(step, result);
    return result;
  }
  function selected(step: Step): boolean | undefined {
    let match = candidate(step);
    const { claim } = step;
    if (!claim || match === false) return match;
    for (const other of exclusive.get(claim.destination) ?? []) {
      const rival = other.claim!;
      if (!competingLabels(claim, rival)) continue;
      const ranking = strength(rival) - strength(claim);
      if (ranking < 0 || (ranking === 0 && other.order >= step.order)) continue;
      const wins = candidate(other);
      if (wins === true) return false;
      if (wins === undefined) match = undefined;
    }
    return match;
  }
  for (const [source, steps] of plans) {
    const indices = new Set<number>();
    let waiting = false;
    for (const step of steps) {
      const match = selected(step);
      if (match === undefined) waiting = true;
      else if (match) indices.add(step.index);
    }
    if (waiting) pending.push(source);
    else if (indices.size) chosen.set(source.id, indices);
  }
  return { chosen, pending };
}

// A general conversation rule and a rule targeting a specific chat can
// affect the same label. Two different, fixed destinations never overlap.
export function conflictingLabelGroup(rules: readonly Membership[]) {
  const seen = new Map<string, Map<string, Group>>();
  const destination = destinations(rules);
  for (const rule of rules) {
    for (const action of rule.actions) {
      if (!action.label || !isLabelAction(action)) continue;
      const priority = labelPriority(rule, action);
      // Unspecified older actions can inherit a label's existing membership.
      if (
        priority.exclusiveGroup === undefined &&
        priority.matchPolicy !== "first"
      )
        continue;
      const member = membership(rule, action);
      const key = JSON.stringify([action.kind, labelKey(action.label)]);
      const scope = destination(rule, action) ?? "";
      const destinations = seen.get(key) ?? new Map<string, Group>();
      const other = scope
        ? (destinations.get(scope) ?? destinations.get(""))
        : [...destinations.values()].find((value) => !sameGroup(value, member));
      if (other && !sameGroup(other, member)) {
        if (other.exclusive !== member.exclusive)
          return `“${action.label}” cannot be both exclusive and non-exclusive on the same destination. Choose the same setting for this label.`;
        return member.exclusive
          ? `“${action.label}” belongs to two exclusive groups on the same destination. Choose one group for this label.`
          : `“${action.label}” belongs to two groups on the same destination. Choose one group for this label.`;
      }
      destinations.set(scope, member);
      seen.set(key, destinations);
    }
  }
}

function sameGroup(a: Group, b: Group) {
  return a.group === b.group && a.exclusive === b.exclusive;
}

// A label belongs to the receiving app and account or item, no matter
// which tab produced it. Disabled members cannot win but their previous
// labels can be superseded until they leave the group.
export function labelGroups(
  rules: readonly Membership[],
  domain: LabelDomain,
  target: string,
): LabelGroups {
  const index = new Map<string, Group & { label: string }>();
  const ambiguous = new Set<string>();
  const destination = destinations(rules);
  for (const rule of rules) {
    for (const action of rule.actions) {
      if (action.kind !== `${domain}.label` || !action.label) continue;
      const scope = destination(rule, action);
      if (scope && scope !== target) continue;
      const member = membership(rule, action);
      if (!member.exclusive && member.group === allKey) continue;
      const key = labelKey(action.label);
      const existing = index.get(key);
      if (existing && !sameGroup(existing, member)) ambiguous.add(key);
      else index.set(key, { ...member, label: action.label });
    }
  }
  // Never delete a label that an older or conflicting definition also
  // assigns to another group.
  for (const key of ambiguous) index.delete(key);
  return index;
}

export function peersForLabel(groups: LabelGroups, label: string) {
  const key = labelKey(label);
  const winner = groups.get(key) ?? ungrouped;
  return [...groups].flatMap(([name, member]) =>
    key !== name && competingLabels(member, winner) ? [member.label] : [],
  );
}

function strength(member: Group) {
  if (isAllExclusive(member)) return 2;
  return member.exclusive ? 1 : 0;
}

// A fresher assignment takes precedence over a previous winner. Among
// simultaneous matches, an exclusive label wins its scope, then order wins.
// Protected labels were assigned manually after classification had started.
export function composeLabels(
  groups: LabelGroups,
  previous: readonly string[],
  applied: readonly string[],
  protectedLabels: readonly string[] = [],
) {
  const value = (label: string) => groups.get(labelKey(label)) ?? ungrouped;
  const result = new Map<string, string>();
  const kept: Group[] = [];
  function add(label: string) {
    const key = labelKey(label);
    const member = value(label);
    if (result.has(key) || kept.some((other) => competingLabels(member, other)))
      return;
    result.set(key, label);
    kept.push(member);
  }
  for (const label of protectedLabels) add(label);
  for (const label of [...applied].sort(
    (left, right) => strength(value(right)) - strength(value(left)),
  ))
    add(label);
  for (const label of previous) add(label);
  const ordered = new Set(
    [...protectedLabels, ...applied, ...previous].map(labelKey),
  );
  return [...ordered].flatMap((k) => result.get(k) ?? []);
}
