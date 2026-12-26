// Providers supply evidence. Only the order shown in Rules decides the order
// of execution. A rule with several matching signals still runs exactly once.
export const exclusiveInstruction =
  "Of the exclusive automations for this trigger, run only the first one that matches.";

export const matchPolicies = ["all", "first"] as const;
export type MatchPolicy = (typeof matchPolicies)[number];

const automaticGroup = "General";
export const allLabels = "All";
export const groupNameLimit = 60;
export type RulePriority = {
  matchPolicy?: MatchPolicy;
  // Omitted follows the inferred policy. Null explicitly opts out.
  exclusiveGroup?: string | null;
};

export function cleanGroupName(name: string) {
  const trimmed = name.trim().replace(/\s+/gu, " ");
  return trimmed.normalize("NFKC").toLowerCase() === allLabels.toLowerCase()
    ? allLabels
    : trimmed;
}

export function groupName(rule: RulePriority) {
  if (rule.exclusiveGroup !== undefined)
    return rule.exclusiveGroup
      ? cleanGroupName(rule.exclusiveGroup)
      : undefined;
  return rule.matchPolicy === "first" ? automaticGroup : undefined;
}

export function groupKey(rule: RulePriority) {
  return groupName(rule)?.normalize("NFKC").toLowerCase();
}

// Keep prompt inference independent from the user's grouping choice.
// A named group also orders rules with only a literal trigger or filters.
export function hasPriority(
  rule: RulePriority & {
    actions?: readonly Pick<RulePriority, "exclusiveGroup">[];
  },
) {
  return !!(
    rule.matchPolicy ||
    rule.exclusiveGroup ||
    rule.actions?.some((a) => a.exclusiveGroup)
  );
}

type Priority = MatchPolicy | RulePriority | undefined;

export function selectInRuleOrder<T extends { id: string }>(
  rules: readonly T[],
  matches: (rule: T) => boolean,
  policy?: (rule: T) => Priority,
): T[] {
  return selectWithPending(rules, matches, policy).selected;
}

// Unknown is different from a negative decision. An unanswered earlier
// exclusive condition can block the next exclusive candidate, but does not
// hold an unrelated match.
export function selectWithPending<T extends { id: string }>(
  rules: readonly T[],
  decision: (rule: T) => boolean | undefined,
  policy?: (rule: T) => Priority,
) {
  const selected: T[] = [];
  const pending: T[] = [];
  const seen = new Set<string>();
  const choose = orderedChoice();
  for (const rule of rules) {
    if (seen.has(rule.id)) continue;
    seen.add(rule.id);
    const priority = policy?.(rule);
    const key =
      priority &&
      groupKey(
        typeof priority === "string" ? { matchPolicy: priority } : priority,
      );
    const hit = choose(key, decision(rule));
    if (hit === true) selected.push(rule);
    if (hit === undefined) pending.push(rule);
  }
  return { selected, pending };
}

// One ordered vote per group. A definite match rules out later candidates
// even while an earlier pending answer can change which of the first two wins.
export function orderedChoice() {
  const groups = new Map<string, "pending" | "found">();
  return (key: string | undefined, hit: boolean | undefined) => {
    if (!key || hit === false) return hit;
    const first = groups.get(key);
    if (first === "found") return false;
    groups.set(key, hit ? "found" : "pending");
    return first === "pending" ? undefined : hit;
  };
}

// A filtered view owns its visible rows only. Use surviving positions for
// reordering and group new rows with their neighbours. Deleting the first
// visible rule must not promote the next one past an unrelated rule.
export function replaceVisibleRules<T extends { id: string }>(
  all: T[],
  visible: (rule: T) => boolean,
  edited: T[],
) {
  const original = new Set(all.filter(visible).map((rule) => rule.id));
  const retained = new Set(
    edited.filter((rule) => original.has(rule.id)).map((rule) => rule.id),
  );
  const result: T[] = [];
  let cursor = 0;
  for (const rule of all) {
    if (!original.has(rule.id)) {
      result.push(rule);
      continue;
    }
    if (!retained.delete(rule.id)) continue;
    while (cursor < edited.length) {
      const next = edited[cursor++];
      result.push(next);
      if (original.has(next.id) && retained.size) break;
    }
  }
  return result.concat(edited.slice(cursor));
}
