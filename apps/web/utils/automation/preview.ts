import "server-only";
import { createScopedLogger, type Logger } from "@/utils/logger";
import { SafeError } from "@/utils/error";
import { planEvents } from "./events";
import { returnsText, labelsSource } from "./action-catalog";
import {
  actionText,
  prepareActionItem,
  textOutput,
  type Invocation,
} from "./execute";
import { manualSteps } from "./manual";
import { templatePattern } from "./operation-input";
import { sampleCases, type RulePreview } from "./sample";
import {
  expand,
  triggerDomain,
  type RuleEvent,
  type Trigger,
} from "./workspace";
import type { WorkflowConfig } from "./workspace-store";

// Never invent a prior action's result or run a provider to get one. Pure
// text outputs can feed a later template, just as in the live pipeline.
function requiresResult(step: Invocation) {
  const { pipeline, action } = step;
  if (!pipeline?.index) return false;
  const { index, values } = pipeline;
  if (action.transform && values[index - 1] === undefined) return true;
  for (const match of JSON.stringify(action).matchAll(templatePattern)) {
    const [root, n] = match[1].split(".");
    if (root === "result" && values[index - 1] === undefined) return true;
    if (
      root === "steps" &&
      (n
        ? values[Number(n) - 1] === undefined
        : Array.from({ length: index }, (_, i) => values[i]).includes(
            undefined,
          ))
    )
      return true;
  }
  return false;
}

export async function previewItem(
  userId: string,
  step: Invocation,
  logger: Logger,
) {
  const prepared = step.prepare
    ? await step.prepare(userId, logger, undefined, "preview")
    : step.item;
  if (!prepared) return null;
  if (requiresResult(step)) return;
  const item = await prepareActionItem(userId, step, prepared, {
    id: step.key,
    logger,
    mode: "preview",
  });
  if (step.pipeline && returnsText(step.action.kind)) {
    step.pipeline.values[step.pipeline.index] = textOutput(
      step.source,
      item,
      actionText(step.action, item),
    );
  }
  return item;
}

export async function previewRules(
  userId: string,
  config: WorkflowConfig,
  trigger: Trigger,
  sample: Omit<RuleEvent, "id">,
  includeOutputs: boolean,
) {
  const domain = triggerDomain(trigger);
  const now = Date.now();
  const cases = sampleCases(
    trigger,
    { ...sample, id: "preview", time: now, now: new Date(now).toISOString() },
    config.rules,
  );
  if (trigger === "notes.checklist" && cases.length > 10)
    throw new SafeError("Test up to 10 unchecked items at a time.");
  const source = cases.map(({ item }) => ({ trigger, item }));
  const steps = cases.some((row) => row.binding)
    ? cases.flatMap(({ binding, item }) =>
        binding ? manualSteps(binding, item) : [],
      )
    : await planEvents(userId, config, source, now, true);
  const matched = new Map<string, string>();
  const labels = new Set<string>();
  const previews: RulePreview[] = [];
  const logger = createScopedLogger("rule-preview");
  for (const step of steps) {
    const item = includeOutputs
      ? await previewItem(userId, step, logger)
      : step.item;
    if (item === null) continue;
    const ruleId = step.ruleId!;
    matched.set(ruleId, step.name);
    const { action } = step;
    if (labelsSource(action, domain) && action.label) labels.add(action.label);
    if (!includeOutputs) continue;
    const index = step.pipeline!.index;
    const preview: RulePreview = {
      ruleId,
      sample: cases.findIndex((row) => row.item === step.item),
      index,
    };
    if (!item) preview.needsResult = true;
    else {
      preview.title = expand(action.title, item) || undefined;
      const generated =
        action.transform ||
        item.prepared ||
        (step.prepare && item.sourceText !== undefined) ||
        item.text !== step.item.text;
      preview.output =
        (actionText(action, item) || (generated ? item.text : "")).slice(
          0,
          16_000,
        ) || undefined;
    }
    previews.push(preview);
  }
  const ruleIds = [...matched.keys()];
  return {
    ruleIds,
    ruleId: ruleIds[0] ?? null,
    ruleName: [...matched.values()].join(" · ") || "No matching automation",
    labels: [...labels],
    label: [...labels][0] ?? null,
    previews,
  };
}
