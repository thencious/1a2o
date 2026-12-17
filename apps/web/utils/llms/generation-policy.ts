import { actionModel } from "@/utils/ai-routing/dispatch";
import { APICallError, RetryError } from "ai";
import type { UserAIFields } from "@/utils/llms/types";
import {
  addUserErrorMessageWithNotification,
  ErrorType,
  type PersistedErrorType,
} from "@/utils/error-messages";
import {
  getAIApiCallError,
  isAnthropicInsufficientBalanceError,
  isContentFilterRefusal,
  isIncorrectAPIKeyError,
  isInsufficientCreditsError,
  isInvalidAIModelError,
  isAPIKeyDeactivatedError,
  isAiQuotaExceededError,
  markAsHandledUserKeyError,
  SafeError,
} from "@/utils/error";
import {
  getConfiguredRolePrimaryModel,
  getModel,
  type ResolvedModel,
  type SelectModel,
} from "@/utils/llms/model";
import {
  assertTrialAiUsageAllowed,
  shouldForceNanoModel,
} from "@/utils/llms/model-usage-guard";
import { extractLLMErrorInfo, isTransientNetworkError } from "./retry";
import { createScopedLogger } from "@/utils/logger";

const logger = createScopedLogger("llms");

const NO_USER_AI_FIELDS: UserAIFields = {
  aiProvider: null,
  aiModel: null,
  aiApiKey: null,
};

type LlmFallbackFailureCategory =
  | "content_filter"
  | "network"
  | "rate_limit"
  | "server_error"
  | "unknown";

export type LlmFallbackFailure = {
  provider: string;
  model: string;
  category: LlmFallbackFailureCategory;
};

export async function resolveModelCandidates({
  modelOptions,
  userEmail,
  userId,
  emailAccountId,
  label,
}: {
  modelOptions: SelectModel;
  userEmail: string;
  userId?: string;
  emailAccountId?: string;
  label: string;
}): Promise<{
  modelOptions: SelectModel;
  modelCandidates: ResolvedModel[];
}> {
  await assertTrialAiUsageAllowed({
    userEmail,
    hasUserApiKey: modelOptions.hasUserApiKey,
    label,
    userId,
    emailAccountId,
  });

  const override = await actionModel(userId, label);
  if (override) return { modelOptions: override, modelCandidates: [override] };
  const effectiveModelOptions = await getCostControlledModelOptions({
    modelOptions,
    userEmail,
    userId,
    emailAccountId,
    label,
  });

  return {
    modelOptions: effectiveModelOptions,
    modelCandidates: getModelCandidates(effectiveModelOptions),
  };
}

export function getResolvedModelKey({
  provider,
  modelName,
}: ResolvedModel): string {
  return `${provider}:${modelName}`;
}

export function getLlmFallbackFailureCategory(
  error: unknown,
): LlmFallbackFailureCategory {
  if (isContentFilterRefusal(error)) return "content_filter";

  const errorInfo = extractLLMErrorInfo(error);
  if (
    errorInfo.isRateLimit ||
    (RetryError.isInstance(error) && isAiQuotaExceededError(error))
  ) {
    return "rate_limit";
  }
  if (isTransientNetworkError(error)) return "network";
  if (errorInfo.retryable) return "server_error";

  return "unknown";
}

export function shouldFallbackToNextModel(error: unknown): boolean {
  const unwrappedError = (error as { error?: unknown })?.error ?? error;

  if (RetryError.isInstance(error) && isAiQuotaExceededError(error)) {
    return true;
  }

  if (isContentFilterRefusal(error)) return true;

  if (
    APICallError.isInstance(unwrappedError) &&
    isInvalidAIModelError(unwrappedError)
  ) {
    return true;
  }

  const llmErrorInfo = extractLLMErrorInfo(error);
  if (llmErrorInfo.retryable) return true;

  return isTransientNetworkError(error);
}

export async function handleError(
  error: unknown,
  userId: string,
  userEmail: string,
  emailAccountId: string,
  label: string,
  modelName: string,
  hasUserApiKey: boolean,
) {
  const apiError = getAIApiCallError(error);
  const isUserKeyInsufficientCredits =
    hasUserApiKey && !!apiError && isInsufficientCreditsError(apiError);

  if (isUserKeyInsufficientCredits) {
    logger.warn("User API key has insufficient credits", {
      userId,
      emailAccountId,
      label,
      modelName,
    });
  } else {
    logger.error("Error in LLM call", {
      error,
      userId,
      userEmail,
      emailAccountId,
      label,
      modelName,
    });
  }

  const notifyUser = async (
    errorType: PersistedErrorType,
    errorMessage: string,
  ) => {
    if (hasUserApiKey) markAsHandledUserKeyError(error);
    await addUserErrorMessageWithNotification({
      userId,
      userEmail,
      emailAccountId,
      errorType,
      errorMessage,
      logger,
    });
  };

  if (APICallError.isInstance(error)) {
    if (isIncorrectAPIKeyError(error)) {
      return await notifyUser(
        ErrorType.INCORRECT_API_KEY,
        "Your AI API key is invalid. Please update it in your settings.",
      );
    }

    if (isInvalidAIModelError(error)) {
      await notifyUser(
        ErrorType.INVALID_AI_MODEL,
        "The AI model you specified does not exist or is unavailable. Please check your settings.",
      );
      const safeError = new SafeError(
        "The AI model you specified does not exist or is unavailable. Please update your AI settings.",
      );
      if (hasUserApiKey) markAsHandledUserKeyError(safeError);
      throw safeError;
    }

    if (isAPIKeyDeactivatedError(error)) {
      return await notifyUser(
        ErrorType.API_KEY_DEACTIVATED,
        "Your AI API key has been deactivated. Please update it in your settings.",
      );
    }
  }

  // Exhausted balances can arrive as retryable 429s, so look beneath retries.
  if (
    apiError &&
    (isAnthropicInsufficientBalanceError(apiError) ||
      (isInsufficientCreditsError(apiError) && hasUserApiKey))
  ) {
    return await notifyUser(
      ErrorType.INSUFFICIENT_CREDITS,
      "Your AI provider account has insufficient credits. Please add credits or update your API key in settings.",
    );
  }

  if (RetryError.isInstance(error) && isAiQuotaExceededError(error)) {
    return await addUserErrorMessageWithNotification({
      userId,
      userEmail,
      emailAccountId,
      errorType: ErrorType.AI_QUOTA_ERROR,
      errorMessage:
        "Your AI provider has rejected requests due to rate limits or quota. Please check your provider account if this persists.",
      logger,
    });
  }
}

async function getCostControlledModelOptions({
  modelOptions,
  userEmail,
  userId,
  emailAccountId,
  label,
}: {
  modelOptions: SelectModel;
  userEmail: string;
  userId?: string;
  emailAccountId?: string;
  label: string;
}): Promise<SelectModel> {
  if (label === "assistant-chat") {
    return modelOptions;
  }

  const guard = await shouldForceNanoModel({
    userEmail,
    hasUserApiKey: modelOptions.hasUserApiKey,
    label,
    userId,
    emailAccountId,
  });

  if (!guard.shouldForce) {
    return modelOptions;
  }

  try {
    const nanoModelOptions = getModel(NO_USER_AI_FIELDS, "nano");
    const configuredNanoModel = getConfiguredRolePrimaryModel("nano");
    const isResolvedConfiguredNanoModel =
      !!configuredNanoModel &&
      nanoModelOptions.provider === configuredNanoModel.provider &&
      nanoModelOptions.modelName === configuredNanoModel.modelName;

    if (!isResolvedConfiguredNanoModel) {
      logger.warn(
        "Nano usage guard triggered but nano model is not available",
        {
          label,
          userId,
          emailAccountId,
          weeklySpendUsd: guard.weeklySpendUsd,
          weeklyLimitUsd: guard.weeklyLimitUsd,
          configuredProvider: configuredNanoModel?.provider,
          configuredModel: configuredNanoModel?.modelName,
          resolvedProvider: nanoModelOptions.provider,
          resolvedModel: nanoModelOptions.modelName,
        },
      );
      return modelOptions;
    }

    if (
      nanoModelOptions.provider === modelOptions.provider &&
      nanoModelOptions.modelName === modelOptions.modelName
    ) {
      return modelOptions;
    }

    logger.info("Switching to nano model due to weekly AI spend", {
      label,
      userId,
      emailAccountId,
      weeklySpendUsd: guard.weeklySpendUsd,
      weeklyLimitUsd: guard.weeklyLimitUsd,
      previousProvider: modelOptions.provider,
      previousModel: modelOptions.modelName,
      nextProvider: nanoModelOptions.provider,
      nextModel: nanoModelOptions.modelName,
    });

    return nanoModelOptions;
  } catch (error) {
    logger.error("Failed to resolve nano model during usage guard", {
      label,
      userId,
      emailAccountId,
      error,
    });
    return modelOptions;
  }
}

function getModelCandidates(modelOptions: SelectModel): ResolvedModel[] {
  const primaryModel: ResolvedModel = {
    provider: modelOptions.provider,
    modelName: modelOptions.modelName,
    model: modelOptions.model,
    providerOptions: modelOptions.providerOptions,
  };

  return [primaryModel, ...modelOptions.fallbackModels];
}
