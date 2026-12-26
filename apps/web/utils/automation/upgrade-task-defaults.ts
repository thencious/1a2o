import { isDeepStrictEqual } from "node:util";
import { taskDefaultPairs } from "./task-workflows";
import type { Workflow } from "./workspace";

// An edit, an intervening action or a different activation boundary makes
// these independent rules. Never infer a merge from the name or action alone.
export function consolidateTaskDefaults(
  rules: Workflow[],
  since: Record<string, number>,
) {
  const replacements: { removed: Workflow; retained: Workflow }[] = [];
  const next = rules.slice();
  const times = { ...since };
  for (const {
    before: [first, second],
    after,
  } of taskDefaultPairs()) {
    const index = next.findIndex((rule) => rule.id === first.id);
    if (
      index < 0 ||
      (since[first.id] ?? 0) !== (since[second.id] ?? 0) ||
      !isDeepStrictEqual(next[index], first) ||
      !isDeepStrictEqual(next[index + 1], second)
    )
      continue;
    replacements.push({ removed: second, retained: after });
    next.splice(index, 2, after);
    delete times[second.id];
  }
  if (replacements.length) return { rules: next, since: times, replacements };
}
