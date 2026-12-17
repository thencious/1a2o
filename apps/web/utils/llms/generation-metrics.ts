import { captureAiGeneration } from "@posthog/ai";
import { saveAiUsage } from "@/utils/usage";
import type { ResolvedModel } from "@/utils/llms/model";
import { getPosthogLlmClient, isPosthogLlmEvalApproved } from "@/utils/posthog";
import { createScopedLogger } from "@/utils/logger";
import type { GenerationContext } from "./types";

const logger = createScopedLogger("llms");

type ProviderCostSource = "openrouter_usage" | "openrouter_step_usage_sum";

type UsageMetadata = {
  providerReportedCost?: number;
  providerUpstreamInferenceCost?: number;
  providerCostSource?: ProviderCostSource;
  providerRequestIds?: string[];
  stepCount?: number;
  toolCallCount?: number;
};

type Usage = Parameters<typeof saveAiUsage>[0]["usage"];
export type MeteredResult = { usage?: Usage | null };

export async function recordGenerationUsage(
  context: GenerationContext,
  candidate: ResolvedModel,
  hasUserApiKey: boolean,
  result: MeteredResult,
) {
  if (!result.usage) return;
  try {
    await saveAiUsage({
      email: context.userEmail,
      userId: context.userId,
      emailAccountId: context.emailAccountId,
      label: context.label,
      provider: candidate.provider,
      model: candidate.modelName,
      usage: result.usage,
      hasUserApiKey,
      ...getUsageMetadata(result),
    });
  } catch (error) {
    // Accounting can fail independently of a billable provider response.
    logger.error("Failed to save AI usage", {
      label: context.label,
      provider: candidate.provider,
      model: candidate.modelName,
      error,
    });
  }
}

export function buildLlmTelemetry({
  userEmail,
  userId,
  emailAccountId,
  label,
  provider,
  modelName,
}: {
  userEmail: string;
  userId?: string;
  emailAccountId?: string;
  label: string;
  provider: string;
  modelName: string;
}) {
  const posthogClient = getPosthogLlmClient();
  if (!posthogClient) return { isEnabled: true };

  const llmEvalsEnabled = isPosthogLlmEvalApproved(userEmail);
  let capturedInput: unknown;

  return {
    isEnabled: true,
    functionId: label,
    recordInputs: llmEvalsEnabled,
    recordOutputs: llmEvalsEnabled,
    integrations: {
      onStart(event: unknown) {
        capturedInput = getTelemetryPrompt(event);
      },
      onEnd(event: unknown) {
        return captureAiGeneration(posthogClient, {
          distinctId: userEmail,
          provider,
          model: modelName,
          input: capturedInput ?? null,
          output: getTelemetryOutput(event),
          usage: toPosthogTokenUsage(event),
          privacyMode: !llmEvalsEnabled,
          stopReason: getTelemetryFinishReason(event),
          properties: {
            label,
            $ai_span_name: label,
            provider,
            model: modelName,
            emailAccountId,
            llmEvalsEnabled,
            ...(userId ? { userId } : {}),
          },
          onError: (error) => {
            logger.error("Failed to capture PostHog AI generation", {
              error,
              label,
            });
          },
        });
      },
    },
  };
}

function getUsageMetadata(result: unknown): UsageMetadata {
  const stepCount = getStepCount(result);
  const toolCallCount = getToolCallCount(result);
  const providerCost = getOpenRouterProviderCost(result);

  return {
    stepCount,
    toolCallCount,
    providerRequestIds: getProviderRequestIds(result),
    providerReportedCost: providerCost.providerReportedCost,
    providerUpstreamInferenceCost: providerCost.providerUpstreamInferenceCost,
    providerCostSource: providerCost.providerCostSource,
  };
}

function getProviderRequestIds(result: unknown): string[] | undefined {
  const requestIds = new Set<string>();

  for (const step of getObjectArrayProperty(result, "steps") ?? []) {
    addProviderRequestId(requestIds, step);
  }
  addProviderRequestId(requestIds, result);

  return requestIds.size > 0 ? [...requestIds] : undefined;
}

function addProviderRequestId(requestIds: Set<string>, result: unknown) {
  const response = getObjectProperty(result, "response");
  const id = getProperty(response, "id");

  if (typeof id === "string" && id) requestIds.add(id);
}

function getStepCount(result: unknown) {
  const steps = getObjectArrayProperty(result, "steps");
  if (!steps) return;

  return steps.length;
}

function getToolCallCount(result: unknown) {
  const steps = getObjectArrayProperty(result, "steps");
  if (!steps) {
    return getObjectArrayProperty(result, "toolCalls")?.length;
  }

  return steps.reduce((count, step) => {
    const toolCalls = getObjectArrayProperty(step, "toolCalls");
    return count + (toolCalls?.length ?? 0);
  }, 0);
}

function getOpenRouterProviderCost(result: unknown): {
  providerReportedCost?: number;
  providerUpstreamInferenceCost?: number;
  providerCostSource?: ProviderCostSource;
} {
  // The SDK's top-level providerMetadata only describes the final step, so
  // per-step usage is the source of truth for multi-step calls.
  const stepUsages = (getObjectArrayProperty(result, "steps") ?? [])
    .map(getOpenRouterUsage)
    .filter((usage) => usage !== null);

  if (stepUsages.length > 0) {
    return {
      providerReportedCost: sumDefined(stepUsages.map((usage) => usage.cost)),
      providerUpstreamInferenceCost: sumDefined(
        stepUsages.map((usage) => usage.upstreamInferenceCost),
      ),
      providerCostSource: "openrouter_step_usage_sum",
    };
  }

  const directUsage = getOpenRouterUsage(result);
  if (!directUsage) return {};

  return {
    providerReportedCost: directUsage.cost,
    providerUpstreamInferenceCost: directUsage.upstreamInferenceCost,
    providerCostSource: "openrouter_usage",
  };
}

function sumDefined(values: Array<number | undefined>) {
  const defined = values.filter((value) => value !== undefined);
  if (defined.length === 0) return;

  return defined.reduce((total, value) => total + value, 0);
}

function getOpenRouterUsage(value: unknown): {
  cost?: number;
  upstreamInferenceCost?: number;
} | null {
  const providerMetadata = getObjectProperty(value, "providerMetadata");
  const openRouterMetadata = getObjectProperty(providerMetadata, "openrouter");
  const usage = getObjectProperty(openRouterMetadata, "usage");
  const costDetails = getObjectProperty(usage, "cost_details");
  const cost = getFiniteNumber(getProperty(usage, "cost"));
  const upstreamInferenceCost = getFiniteNumber(
    getProperty(costDetails, "upstream_inference_cost"),
  );

  if (cost === undefined && upstreamInferenceCost === undefined) return null;

  return { cost, upstreamInferenceCost };
}

function getObjectArrayProperty(value: unknown, key: string) {
  const property = getProperty(value, key);
  if (!Array.isArray(property)) return;

  return property.filter(
    (item): item is Record<string, unknown> =>
      typeof item === "object" && item !== null,
  );
}

function getObjectProperty(value: unknown, key: string) {
  const property = getProperty(value, key);
  if (
    typeof property !== "object" ||
    property === null ||
    Array.isArray(property)
  ) {
    return;
  }

  return property as Record<string, unknown>;
}

function getProperty(value: unknown, key: string) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return;
  }

  const record = value as Record<string, unknown>;
  return record[key];
}

function getFiniteNumber(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;

  if (typeof value === "string" && value) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
}

function getTelemetryPrompt(event: unknown) {
  const messages = getProperty(event, "messages");
  const hasMessages = Array.isArray(messages) && messages.length > 0;
  const instructions =
    getProperty(event, "instructions") ?? getProperty(event, "system");
  const hasInstructions =
    typeof instructions === "string" && instructions.length > 0;
  const prompt = getProperty(event, "prompt");
  const hasPrompt = typeof prompt === "string" && prompt.length > 0;

  if (hasMessages && hasInstructions) {
    return { instructions, messages };
  }
  if (hasMessages) return messages;
  if (hasPrompt) return prompt;
  if (hasInstructions) return instructions;
  return null;
}

function getTelemetryOutput(event: unknown) {
  const object = getProperty(event, "object");
  if (object != null) return object;

  const text = getProperty(event, "text");
  const hasText = typeof text === "string" && text.length > 0;
  const toolCalls = getNonEmptyArrayProperty(event, "toolCalls");
  const toolResults = getNonEmptyArrayProperty(event, "toolResults");
  const content = getNonEmptyArrayProperty(event, "content");

  if (toolCalls || toolResults || content) {
    return {
      ...(hasText ? { text } : {}),
      ...(toolCalls ? { toolCalls } : {}),
      ...(toolResults ? { toolResults } : {}),
      ...(content ? { content } : {}),
    };
  }

  return hasText ? text : null;
}

function getNonEmptyArrayProperty(event: unknown, key: string) {
  const value = getProperty(event, key);
  if (!Array.isArray(value) || value.length === 0) return;
  return value;
}

function getTelemetryFinishReason(event: unknown) {
  const finishReason = getProperty(event, "finishReason");
  return typeof finishReason === "string" ? finishReason : undefined;
}

function toPosthogTokenUsage(event: unknown) {
  const usage = getObjectProperty(event, "usage");
  if (!usage) return;

  return {
    inputTokens: getFiniteNumber(getProperty(usage, "inputTokens")),
    outputTokens: getFiniteNumber(getProperty(usage, "outputTokens")),
    reasoningTokens: getFiniteNumber(
      getProperty(
        getObjectProperty(usage, "outputTokenDetails"),
        "reasoningTokens",
      ),
    ),
    cacheReadInputTokens: getFiniteNumber(
      getProperty(
        getObjectProperty(usage, "inputTokenDetails"),
        "cacheReadTokens",
      ),
    ),
  };
}
