import "server-only";
import type { Invocation } from "./execute";
import {
  getWorkflows,
  sameExecution,
  type WorkflowConfig,
  type Run,
} from "./workspace-store";
import type { Workflow } from "./workspace";

export type RuleCheck = () => Promise<void>;
export class RuleChanged extends Error {}
export class DeliveryExpired extends RuleChanged {}

// A saved rule is authorized for one activation. A rename, or an edit to a
// different rule, leaves that activation intact. Check again at the effect,
// since prompts and destination lookups can finish much later.
export function ruleCheck(
  userId: string,
  original: WorkflowConfig,
  { source, ruleId, manual, synced, background }: Invocation,
): RuleCheck {
  const expected = original.rules.find((rule) => rule.id === ruleId);
  return async () => {
    await background?.parentCheck?.();
    const current = await getWorkflows(userId, source);
    const rule = current.rules.find((entry) => entry.id === ruleId);
    if (
      !expected ||
      !rule?.enabled ||
      (!manual && !current.enabled) ||
      (synced &&
        (current.syncPaused ||
          original.syncRevision !== current.syncRevision)) ||
      (original.revision !== current.revision &&
        (current.since[rule.id] !== original.since[rule.id] ||
          !sameExecution(expected, rule))) ||
      (background?.eligible && !background.eligible(original, expected))
    )
      throw new RuleChanged();
  };
}

export type RuleEligibility = (book: WorkflowConfig, rule: Workflow) => boolean;

// A rule depends on its own earlier steps. A destination can additionally
// require sequential writes to a single resource. Neither dependency should
// prevent work on unrelated resources or hide the first failure.
export async function runInOrder<
  T extends Pick<Invocation, "pipeline" | "sequence">,
>(
  actions: readonly T[],
  run: (step: T) => Promise<Run["status"] | "duplicate" | undefined>,
  onError?: (step: T, error: unknown) => void,
) {
  const blocked = new Set<object>();
  const errors: unknown[] = [];
  for (const action of actions) {
    const chain = action.pipeline?.values;
    const sequence = action.sequence;
    if (
      !(chain && blocked.has(chain)) &&
      !(sequence && blocked.has(sequence))
    ) {
      try {
        if ((await run(action)) !== "retrying") continue;
      } catch (error) {
        if (onError) onError(action, error);
        else errors.push(error);
      }
    }
    if (chain) blocked.add(chain);
    if (sequence) blocked.add(sequence);
  }
  if (errors.length) throw errors[0];
}
