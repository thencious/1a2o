import { readCooldowns } from "./cooldown-store";
import { syncTrigger } from "./trigger-logic";
import { listensForSync } from "./trigger-logic";
import { withLabelChoices } from "./rule-labels";
import { prepareRuleSave } from "./prompt-review";
import { synchronizedRule } from "./upgrade";
import { previewRules } from "./preview";
import { isDeepStrictEqual } from "node:util";
import { triggerDomain, type Trigger } from "./workspace";
import { read, path, update, projection, labelsForItem } from "./label-store";
import {
  sameSnapshot,
  olderSnapshot,
  sourceTime,
} from "./classification-results";
import { dispatchSynced } from "./apply-classification";
import { type RuleEvent, type Workflow, saveWorkflows } from "./workspace";
import { replaceVisibleRules } from "./rule-priority";
import { createScopedLogger, type Logger } from "@/utils/logger";
import "server-only";
import { after } from "next/server";
import { SafeError } from "@/utils/error";
import type { RuleDomain, RuleItem, saveLocalRules } from "./local-rules";
import type { z } from "zod";
import {
  getWorkflows,
  updateRuleBook,
  type WorkflowUpdate,
} from "./workspace-store";

const active = new Set<string>();
export async function getLocalRules(userId: string, domain: RuleDomain) {
  const state = await read(userId, domain);
  return {
    // Edits must use the book revision even when only the interval changed
    // and the last classification can still be reused.
    revision: state.config.revision,
    enabled: !state.config.syncPaused,
    rules: state.config.rules.filter(visibleInClassification).map(projection),
    labels: [...new Set(Object.values(state.assignedLabels ?? {}).flat())],
    history: state.history,
    lastError: state.lastError,
    retryAt: state.retryAt,
    working: active.has(path(userId, domain)),
  };
}
export async function setLocalRules(
  userId: string,
  input: z.infer<typeof saveLocalRules>,
) {
  await saveClassification(userId, input);
  return { saved: true };
}
export async function saveClassification(
  userId: string,
  input: z.infer<typeof saveLocalRules>,
  workflows?: WorkflowUpdate,
) {
  const config = await getWorkflows(userId, input.domain);
  const synced = new Map(
    config.rules.filter(visibleInClassification).map((rule) => [rule.id, rule]),
  );
  const rules = input.rules.map((entry) => {
    const stored = synced.get(entry.id);
    const previous = stored && withLabelChoices(stored);
    const next = synchronizedRule(input.domain, entry);
    if (!previous) return prepareRuleSave(next);
    const view = projection(previous);
    if (isDeepStrictEqual(view, entry)) return previous;
    // Chat and compact clients receive the inferred mode as a projection.
    // Recheck the instructions on edit, never accept a separate override.
    return prepareRuleSave(
      {
        ...previous,
        ...next,
        trigger: previous.trigger,
        filters: previous.filters,
        matchPolicy: previous.matchPolicy,
        prompt:
          view.condition === entry.condition ? previous.prompt : next.prompt,
        promptSteps: previous.promptSteps,
        actions:
          isDeepStrictEqual(view.steps, entry.steps) &&
          view.action === entry.action &&
          view.exclusiveGroup === entry.exclusiveGroup &&
          view.labelGroup === entry.labelGroup &&
          view.label === entry.label
            ? previous.actions
            : next.actions,
      },
      previous,
    );
  });
  const all = workflows
    ? replaceVisibleRules(
        config.rules,
        (r) => !visibleInClassification(r),
        workflows.rules,
      )
    : config.rules;
  const next = saveWorkflows.parse({
    domain: input.domain,
    enabled: workflows?.enabled ?? config.enabled,
    revision: workflows?.revision ?? config.revision,
    rules: replaceVisibleRules(all, visibleInClassification, rules),
  });
  return updateRuleBook(userId, input.domain, next, async (current) => {
    if (input.revision !== current.revision)
      throw new SafeError(
        "Automations changed in another window. Refresh before saving.",
      );
    return { syncPaused: !input.enabled };
  });
}
export async function labelRuleItems(
  userId: string,
  domain: RuleDomain,
  items: RuleItem[],
  loadContext?: (item: RuleItem) => Promise<string>,
  metadata?: (
    item: RuleItem,
  ) => (Partial<RuleEvent> & { time: number }) | undefined,
  logger?: Logger,
) {
  const configuredOwner =
    process.env.LOCAL_BEEPER_OWNER_ID || process.env.LOCAL_AGENTS_OWNER_ID;
  if (!configuredOwner || userId !== configuredOwner)
    return {} as Record<string, string[]>;
  const state = await read(userId, domain);
  const labels = Object.fromEntries(
    items.map((item) => [item.id, labelsForItem(state, item.id)]),
  );
  const observedAt = Date.now();
  const enabled = state.rules.filter((rule) => rule.enabled);
  if (
    !state.enabled ||
    !enabled.length ||
    active.has(path(userId, domain)) ||
    state.retryAt > observedAt
  )
    return labels;
  const changed = items.flatMap((item) => {
    const result = state.results[item.id];
    const unchanged = sameSnapshot(result, item, state.revision);
    if (unchanged && !result.held?.length) return [];
    if (
      olderSnapshot(
        {
          sourceAt: sourceTime(
            domain,
            item,
            observedAt,
            domain === "calendars" ? metadata?.(item)?.time : undefined,
          ),
          observedAt,
        },
        result,
      )
    )
      return [];
    return [{ item, held: unchanged ? result.held : undefined }];
  });
  if (!changed.length) return labels;
  // The common refresh with no changes never reads the cooldown ledger.
  const cooling = enabled.some((r) => r.cooldownMs)
    ? await readCooldowns(userId, domain)
    : undefined;
  const pending = changed
    .filter(({ item, held }) => {
      const scope =
        domain === "messages"
          ? { chatId: item.id }
          : { itemId: item.id, ...metadata?.(item) };
      return enabled.some(
        (rule) =>
          (!held || held.includes(rule.id)) &&
          !cooling?.(rule, scope, observedAt),
      );
    })
    .map((row) => row.item)
    .sort(
      (a, b) =>
        Number(Boolean(state.results[a.id])) -
        Number(Boolean(state.results[b.id])),
    )
    .slice(0, 10);
  const key = path(userId, domain);
  if (pending.length && !active.has(key)) {
    active.add(key);
    after(async () => {
      try {
        const current = await getWorkflows(userId, domain);
        if (
          !current.enabled ||
          current.syncPaused ||
          current.syncRevision !== state.revision
        )
          return;
        const contextItems = await Promise.all(
          pending.map(async (item) => ({
            ...item,
            text: loadContext
              ? await loadContext(item).catch(() => item.text)
              : item.text,
          })),
        );
        await dispatchSynced(
          userId,
          domain,
          state.config,
          pending.map((item, index) => ({
            item,
            observedAt,
            context: contextItems[index].text,
            existing: !!state.results[item.id],
            metadata: metadata?.(item),
          })),
          logger ?? createScopedLogger("synced-rules"),
        );
      } catch (error) {
        await update(userId, domain, async (current) => {
          if (current.revision !== state.revision) return;
          current.lastError =
            error instanceof Error
              ? error.message
              : "Classification will retry.";
          current.retryAt = Date.now() + 300_000;
        });
      } finally {
        active.delete(key);
      }
    });
  }
  return labels;
}
export async function testLocalRules(
  userId: string,
  domain: RuleDomain,
  text: string,
) {
  return testRuleMatches(userId, syncTrigger(domain), {
    title: "Automation test",
    text,
  });
}

export async function testRuleMatches(
  userId: string,
  trigger: Trigger,
  sample: Omit<RuleEvent, "id">,
  includeOutputs = false,
  expectedRevision?: string,
) {
  const config = await getWorkflows(userId, triggerDomain(trigger));
  if (expectedRevision !== undefined && config.revision !== expectedRevision)
    throw new SafeError(
      "These automations changed. Refresh before testing them.",
    );
  return previewRules(userId, config, trigger, sample, includeOutputs);
}

function visibleInClassification(rule: Workflow) {
  return listensForSync(rule) && !!(rule.matchPolicy || rule.promptReview);
}
