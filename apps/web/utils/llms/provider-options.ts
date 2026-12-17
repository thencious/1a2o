import type {
  SharedV4ProviderOptions as LLMProviderOptions,
  JSONObject,
} from "@ai-sdk/provider";
import type { ModelMessage, JSONValue } from "ai";
import type { ResolvedModel } from "@/utils/llms/model";
import {
  buildCachedSystemMessages,
  getSystemCacheProviderOptions,
} from "@/utils/llms/caching";
import { Provider } from "@/utils/llms/config";
import type { GenerationContext } from "./types";
import { buildLlmTelemetry } from "./generation-metrics";

export function modelRequest(
  context: GenerationContext,
  candidate: ResolvedModel,
  options: {
    headers?: Record<string, string | undefined>;
    providerOptions?: LLMProviderOptions;
  },
) {
  const providerOptions = mergeProviderOptions(
    candidate.providerOptions,
    options.providerOptions,
  );
  return {
    // Prompt hardening and cache breakpoints use system messages in AI SDK 7.
    allowSystemInMessages: true as const,
    headers: { ...options.headers, "x-inbox-zero-feature": context.label },
    telemetry: buildLlmTelemetry({
      ...context,
      provider: candidate.provider,
      modelName: candidate.modelName,
    }),
    providerOptions: withOpenRouterMetadata({
      provider: candidate.provider,
      providerOptions,
      userId: context.userId,
      label: context.label,
      emailAccountId: context.emailAccountId,
    }),
  };
}
export function buildSystemPromptCacheOverrides({
  protectedOptions,
  providerOptions,
  provider,
  cacheKey,
}: {
  protectedOptions: { instructions?: unknown; prompt?: unknown };
  providerOptions: LLMProviderOptions;
  provider: string;
  cacheKey: string;
}):
  | {
      messages: ModelMessage[];
      instructions: undefined;
      prompt: undefined;
      providerOptions: LLMProviderOptions;
    }
  | undefined {
  if (
    typeof protectedOptions.instructions !== "string" ||
    typeof protectedOptions.prompt !== "string"
  ) {
    return;
  }

  return {
    messages: buildCachedSystemMessages({
      system: protectedOptions.instructions,
      prompt: protectedOptions.prompt,
      provider,
    }),
    instructions: undefined,
    prompt: undefined,
    providerOptions: mergeProviderOptions(
      providerOptions,
      getSystemCacheProviderOptions(provider, { cacheKey }),
    ),
  };
}

function mergeProviderOptions(
  ...providerOptionsList: (LLMProviderOptions | undefined)[]
) {
  const merged: LLMProviderOptions = {};

  for (const options of providerOptionsList) {
    if (!options) continue;

    for (const [providerKey, value] of Object.entries(options)) {
      merged[providerKey] = {
        ...(merged[providerKey] || {}),
        ...value,
      };
    }
  }

  return merged;
}

function withOpenRouterMetadata({
  provider,
  providerOptions,
  userId,
  label,
  emailAccountId,
}: {
  provider: string;
  providerOptions: LLMProviderOptions;
  userId?: string;
  label?: string;
  emailAccountId?: string;
}) {
  if (provider !== Provider.OPENROUTER) return providerOptions;

  const openRouterOptions = providerOptions.openrouter || {};
  const nextOpenRouterOptions: JSONObject = {
    ...openRouterOptions,
  };

  let changed = false;

  if (
    userId &&
    !(typeof openRouterOptions.user === "string" && openRouterOptions.user)
  ) {
    nextOpenRouterOptions.user = userId;
    changed = true;
  }

  const openRouterTrace = isJsonObject(openRouterOptions.trace)
    ? openRouterOptions.trace
    : undefined;

  const nextTrace: JSONObject = {
    ...(openRouterTrace || {}),
  };
  let traceChanged = false;

  if (label && typeof nextTrace.trace_name !== "string") {
    nextTrace.trace_name = label;
    traceChanged = true;
  }

  if (label && typeof nextTrace.generation_name !== "string") {
    nextTrace.generation_name = label;
    traceChanged = true;
  }

  if (emailAccountId && typeof nextTrace.email_account_id !== "string") {
    nextTrace.email_account_id = emailAccountId;
    traceChanged = true;
  }

  if (traceChanged) {
    nextOpenRouterOptions.trace = nextTrace;
    changed = true;
  }

  if (!changed) return providerOptions;

  return {
    ...providerOptions,
    openrouter: nextOpenRouterOptions,
  };
}

function isJsonObject(value: JSONValue | undefined): value is JSONObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
