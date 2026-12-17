import type { SharedV4ProviderOptions as LLMProviderOptions } from "@ai-sdk/provider";
import {
  type ModelMessage,
  type Tool,
  ToolLoopAgent,
  type JSONValue,
  type FlexibleSchema,
  type InferSchema,
  type GenerateObjectResult,
  generateObject,
  generateText,
  streamText,
  smoothStream,
  isStepCount,
  type StreamTextOnEndCallback,
  type GenerateTextOnStepEndCallback,
  type PrepareStepFunction,
  type StopCondition,
  NoObjectGeneratedError,
  TypeValidationError,
} from "ai";
import type { EmailAccountWithAI, UserAIFields } from "@/utils/llms/types";
import {
  attachLlmRepairMetadata,
  captureException,
  isContentFilterRefusal,
  SafeError,
} from "@/utils/error";
import {
  getModel,
  type ModelType,
  type ResolvedModel,
  type SelectModel,
} from "@/utils/llms/model";
import { getModelForUseCase, type LlmUseCase } from "@/utils/llms/use-cases";
import {
  appendOllamaOnlySystemGuidance,
  OLLAMA_STRUCTURED_OUTPUT_GUIDANCE,
} from "@/utils/llms/ollama-guidance";
import {
  applyPromptHardeningToMessages,
  applyPromptHardeningToSystem,
  type PromptHardening,
} from "@/utils/ai/security";
import {
  enforceSensitiveDataPolicy,
  redactSensitiveContentForLogging,
} from "@/utils/llms/sensitive-content";
import { withNetworkRetry, withLLMRetry } from "./retry";
import { createScopedLogger } from "@/utils/logger";
import type { GenerationContext } from "./types";
import { prepareTools } from "./tool-bridge";
import {
  buildSystemPromptCacheOverrides,
  modelRequest,
} from "./provider-options";
import {
  recordGenerationUsage,
  type MeteredResult,
} from "./generation-metrics";
import {
  repairObjectText,
  buildRepairMetadata,
  type RepairAttemptState,
} from "./object-repair";
import {
  type LlmFallbackFailure,
  getLlmFallbackFailureCategory,
  getResolvedModelKey,
  handleError,
  resolveModelCandidates,
  shouldFallbackToNextModel,
} from "./generation-policy";

const logger = createScopedLogger("llms");

const MAX_LOG_LENGTH = 200;
type LlmEmailAccount = {
  sensitiveDataPolicy?: EmailAccountWithAI["sensitiveDataPolicy"];
  email: EmailAccountWithAI["email"];
  id: EmailAccountWithAI["id"];
  userId: EmailAccountWithAI["userId"];
};

type ToolCallAgentResolvedModel = {
  modelName?: string;
  provider: string;
  providerOptions: LLMProviderOptions;
};

type GenerationOptions = {
  emailAccount: LlmEmailAccount;
  label: string;
  modelOptions: SelectModel;
  promptHardening: PromptHardening;
  onModelUsed?: (
    model: Pick<ResolvedModel, "provider" | "modelName">,
  ) => void | Promise<void>;
};

type PromptOptions = {
  instructions?: unknown;
  prompt?: unknown;
  messages?: unknown;
  headers?: Record<string, string | undefined>;
  providerOptions?: LLMProviderOptions;
};

type GenerationAttempt<Options> = {
  candidate: ResolvedModel;
  context: GenerationContext;
  options: Options;
  settings: ReturnType<typeof modelRequest>;
  repairText: (input: { text: string }) => Promise<string>;
};

export function createGenerateText(
  config: GenerationOptions,
): typeof generateText {
  return async (options, ...args) => {
    const result = await executeGeneration(
      config,
      options,
      "text",
      async (attempt) => {
        const { candidate, context, options, settings } = attempt;
        const { model, tools } = await prepareTools({
          candidate,
          context,
          tools: options.tools,
          policy: config.emailAccount.sensitiveDataPolicy,
        });
        const request = { ...options, ...settings, model };
        request.tools = tools;
        return generateText(request, ...args);
      },
    );
    if (options.tools) {
      logger.trace("Result", {
        label: config.label,
        result: result.toolCalls?.[0]?.input,
      });
    }
    return result;
  };
}

export function createGenerateObject(
  config: GenerationOptions & {
    // Only set for a stable per-account system prompt.
    cacheSystemPrompt?: boolean;
  },
): typeof generateObject {
  return async function generateWithFallback<
    SCHEMA extends FlexibleSchema<unknown> = FlexibleSchema<JSONValue>,
    OUTPUT extends
      | "object"
      | "array"
      | "enum"
      | "no-schema" = InferSchema<SCHEMA> extends string ? "enum" : "object",
    RESULT = OUTPUT extends "array"
      ? Array<InferSchema<SCHEMA>>
      : InferSchema<SCHEMA>,
  >(
    options: Parameters<typeof generateObject<SCHEMA, OUTPUT, RESULT>>[0],
  ): Promise<GenerateObjectResult<RESULT>> {
    return executeGeneration(config, options, "object", async (attempt) => {
      const { candidate, context, settings, repairText } = attempt;
      const protectedOptions = appendOllamaOnlySystemGuidance(
        attempt.options,
        candidate,
        OLLAMA_STRUCTURED_OUTPUT_GUIDANCE,
      );
      // The cache has to describe the exact prompt sent after DLP and hardening.
      const cache = config.cacheSystemPrompt
        ? buildSystemPromptCacheOverrides({
            protectedOptions,
            providerOptions: settings.providerOptions,
            provider: candidate.provider,
            cacheKey: context.emailAccountId,
          })
        : undefined;
      const request = {
        repairText,
        ...protectedOptions,
        ...settings,
        model: candidate.model,
        ...cache,
      } as Parameters<typeof generateObject<SCHEMA, OUTPUT, RESULT>>[0];
      const result = await generateObject<SCHEMA, OUTPUT, RESULT>(request);
      logger.trace("Generated object", {
        label: context.label,
        result: result.object,
      });
      return result;
    });
  };
}
type ModelRouteSelection =
  | { modelType?: ModelType; useCase?: never }
  | { modelType?: never; useCase: LlmUseCase };

type BaseStreamOptions = ModelRouteSelection & {
  userAi: UserAIFields;
  messages: ModelMessage[];
  promptHardening: PromptHardening;
  maxSteps?: number;
  userId?: string;
  emailAccountId: string;
  userEmail: string;
  usageLabel: string;
  providerOptions?: LLMProviderOptions;
  sensitiveDataPolicy?: string | null;
};

type ChatCompletionStreamOptions = BaseStreamOptions & {
  tools?: Record<string, Tool>;
  onEnd?: StreamTextOnEndCallback<Record<string, Tool>>;
  onStepEnd?: GenerateTextOnStepEndCallback<Record<string, Tool>>;
};

type ToolCallAgentStreamOptions = ChatCompletionStreamOptions & {
  modelOverride?: SelectModel;
  activeTools?: Array<string>;
  prepareStep?: PrepareStepFunction<Record<string, Tool>>;
  stopWhen?: StopCondition<Record<string, Tool>>;
  onModelResolved?: (resolvedModel: ToolCallAgentResolvedModel) => void;
  temperature?: number;
  abortSignal?: AbortSignal;
};

export async function chatCompletionStream(
  options: ChatCompletionStreamOptions,
) {
  return runStream(options, ({ settings, messages, onError }) =>
    streamText({
      ...settings,
      messages,
      experimental_transform: smoothStream({ chunking: "word" }),
      onStepEnd: options.onStepEnd,
      onError,
    }),
  );
}

export async function toolCallAgentStream(options: ToolCallAgentStreamOptions) {
  return runStream(options, ({ settings, messages, bridged }) => {
    const agent = new ToolLoopAgent({
      ...settings,
      activeTools: bridged ? undefined : options.activeTools,
      prepareStep: options.prepareStep,
      temperature: options.temperature,
    });
    return agent.stream({
      messages,
      experimental_transform: smoothStream({ chunking: "word" }),
      onStepEnd: options.onStepEnd,
      abortSignal: options.abortSignal,
    });
  });
}

async function executeGeneration<
  Options extends PromptOptions,
  Result extends MeteredResult,
>(
  config: GenerationOptions,
  input: Options,
  kind: "text" | "object",
  run: (attempt: GenerationAttempt<Options>) => Promise<Result>,
): Promise<Result> {
  const { emailAccount, label, promptHardening } = config;
  const context = {
    label,
    userId: emailAccount.userId,
    userEmail: emailAccount.email,
    emailAccountId: emailAccount.id,
  };
  const { modelCandidates, modelOptions } = await resolveModelCandidates({
    ...context,
    modelOptions: config.modelOptions,
  });
  const options = enforceSensitiveDataPolicy({
    options: {
      ...input,
      instructions: applyPromptHardeningToSystem({
        instructions:
          typeof input.instructions === "string"
            ? input.instructions
            : undefined,
        promptHardening,
      }),
    },
    policy: emailAccount.sensitiveDataPolicy,
    logger,
    label,
    userId: context.userId,
    emailAccountId: context.emailAccountId,
  });
  logger.trace(`Generating ${kind}`, {
    label,
    promptHardening,
    instructions: redactedExcerpt(options.instructions),
    prompt: redactedExcerpt(options.prompt),
  });
  if (
    kind === "object" &&
    typeof options.prompt === "string" &&
    !options.prompt.includes("JSON") &&
    !(
      typeof options.instructions === "string" &&
      options.instructions.includes("JSON")
    )
  ) {
    logger.warn("Missing JSON in prompt", { label });
  }

  const failures: LlmFallbackFailure[] = [];
  for (const [index, candidate] of modelCandidates.entries()) {
    const { modelName, provider } = candidate;
    let repairAttempt: RepairAttemptState | undefined;
    const generate = async () => {
      try {
        return await run({
          candidate,
          context,
          options,
          settings: modelRequest(context, candidate, options),
          async repairText({ text }) {
            logger.info("Repairing text", { label });
            const repaired = repairObjectText(text, label);
            repairAttempt = repaired.attempt;
            return repaired.text;
          },
        });
      } catch (error) {
        // Validation can fail after a billable completion. Record that attempt
        // before retrying, without replacing the original provider error.
        if (kind === "object" && NoObjectGeneratedError.isInstance(error)) {
          await recordGenerationUsage(
            context,
            candidate,
            modelOptions.hasUserApiKey,
            error,
          );
        }
        throw error;
      }
    };

    let result: Result;
    try {
      result = await withLLMRetry(
        () =>
          withNetworkRetry(generate, {
            label,
            shouldRetry: kind === "object" ? retryInvalidObject : undefined,
          }),
        { label },
      );
    } catch (error) {
      if (error instanceof SafeError) throw error;
      if (kind === "object") {
        attachLlmRepairMetadata(
          error,
          buildRepairMetadata({
            attempt: repairAttempt,
            label,
            provider,
            model: modelName,
          }),
        );
      }
      const next = modelCandidates[index + 1];
      if (next && shouldFallbackToNextModel(error)) {
        failures.push({
          provider,
          model: modelName,
          category: getLlmFallbackFailureCategory(error),
        });
        logger.warn("LLM call failed, trying fallback model", {
          label,
          provider,
          model: modelName,
          fallbackProvider: next.provider,
          fallbackModel: next.modelName,
          error,
        });
        continue;
      }
      await handleError(
        error,
        context.userId,
        context.userEmail,
        context.emailAccountId,
        label,
        modelName,
        modelOptions.hasUserApiKey,
      );
      throw error;
    }

    // A completed generation must never be replayed for a failed local write.
    await recordGenerationUsage(
      context,
      candidate,
      modelOptions.hasUserApiKey,
      result,
    );
    try {
      await config.onModelUsed?.({ provider, modelName });
    } catch (error) {
      logger.error("Failed to record AI model attribution", {
        error,
        label,
        provider,
        modelName,
      });
    }
    if (kind === "object") {
      logger.info("LLM object generation completed", {
        label,
        candidateCount: modelCandidates.length,
        fallbackUsed: index > 0,
        fallbackDepth: index,
        selectedProvider: provider,
        selectedModel: modelName,
        attemptedModels: modelCandidates
          .slice(0, index + 1)
          .map(getResolvedModelKey),
        failedModels: failures.map(
          ({ provider, model }) => `${provider}:${model}`,
        ),
        failureCategories: failures.map(({ category }) => category),
      });
    }
    return result;
  }
  throw new Error("No models available for generation");
}

function redactedExcerpt(value: unknown) {
  return typeof value === "string"
    ? redactSensitiveContentForLogging(value)?.slice(0, MAX_LOG_LENGTH)
    : undefined;
}

function retryInvalidObject(error: unknown) {
  return (
    (NoObjectGeneratedError.isInstance(error) &&
      !isContentFilterRefusal(error)) ||
    TypeValidationError.isInstance(error)
  );
}

type StreamStart = {
  settings: ReturnType<typeof modelRequest> & {
    model: ResolvedModel["model"];
    tools?: Record<string, Tool>;
    stopWhen?: ToolCallAgentStreamOptions["stopWhen"];
    onEnd: (result: MeteredResult) => Promise<void>;
  };
  messages: ModelMessage[];
  bridged: boolean;
  onError: (error: unknown) => void;
};

async function runStream<Result>(
  options: ToolCallAgentStreamOptions,
  start: (input: StreamStart) => Result | Promise<Result>,
): Promise<Result> {
  const {
    userId,
    emailAccountId,
    userEmail,
    usageLabel: label,
    maxSteps,
  } = options;
  const context = { userId, emailAccountId, userEmail, label };
  const { modelOptions, modelCandidates } = options.modelOverride
    ? {
        modelOptions: options.modelOverride,
        modelCandidates: [options.modelOverride],
      }
    : await resolveModelCandidates({
        ...context,
        modelOptions: getModelOptionsForRoute(options),
      });
  const { messages } = enforceSensitiveDataPolicy({
    options: {
      messages: applyPromptHardeningToMessages({
        messages: options.messages,
        promptHardening: options.promptHardening,
      }),
    },
    policy: options.sensitiveDataPolicy,
    logger,
    label,
    userId,
    emailAccountId,
  });
  function onError(error: unknown) {
    logger.error("Error in chat completion stream", {
      label,
      userEmail,
      error,
    });
    captureException(error, { userEmail, extra: { label } });
  }

  for (const [index, candidate] of modelCandidates.entries()) {
    const { provider, modelName } = candidate;
    const request = modelRequest(context, candidate, options);
    const { model, tools, bridged } = await prepareTools({
      context,
      candidate,
      tools: options.tools,
      policy: options.sensitiveDataPolicy,
      abortSignal: options.abortSignal,
      activeTools: options.activeTools,
    });
    options.onModelResolved?.({
      provider,
      modelName,
      providerOptions: request.providerOptions,
    });

    try {
      return await start({
        messages,
        bridged,
        onError,
        settings: {
          ...request,
          model,
          tools,
          stopWhen:
            options.stopWhen ?? (maxSteps ? isStepCount(maxSteps) : undefined),
          async onEnd(result) {
            try {
              await Promise.all([
                recordGenerationUsage(
                  context,
                  candidate,
                  modelOptions.hasUserApiKey,
                  result,
                ),
                options.onEnd?.(
                  result as Parameters<
                    NonNullable<ChatCompletionStreamOptions["onEnd"]>
                  >[0],
                ),
              ]);
            } catch (error) {
              logger.error("Error in onEnd callback", {
                label,
                userEmail,
                error,
              });
              logger.trace("Result", { result });
              captureException(error, { userEmail, extra: { label } });
            }
          },
        },
      });
    } catch (error) {
      const next = modelCandidates[index + 1];
      if (!next || !shouldFallbackToNextModel(error)) {
        onError(error);
        throw error;
      }
      logger.warn("Stream failed, trying fallback model", {
        label,
        provider,
        model: modelName,
        fallbackProvider: next.provider,
        fallbackModel: next.modelName,
        error,
      });
    }
  }
  throw new Error("No models available for stream");
}
function getModelOptionsForRoute({
  userAi,
  modelType,
  useCase,
}: {
  userAi: UserAIFields;
} & ModelRouteSelection): SelectModel {
  if (modelType && useCase) {
    throw new Error("Provide either useCase or modelType, not both");
  }

  return useCase
    ? getModelForUseCase(userAi, useCase)
    : getModel(userAi, modelType);
}
