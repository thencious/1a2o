import "server-only";
import { createHmac } from "node:crypto";
import { createOpenAI } from "@ai-sdk/openai";
import { generateText, jsonSchema, Output, tool, type ModelMessage } from "ai";
import { env } from "@/env";
import { chatGPTModel } from "@/utils/chatgpt/service";
import type { SelectModel } from "@/utils/llms/model";
import { textActionRoute } from "./text-route";
import { submittedItems } from "@/utils/ai-usage/record";
import { agentCompletion } from "./agent";
import type { TextActionRoute } from "./catalog";

const gateway = "http://127.0.0.1:3010/api/v1";
type CompletionRoute = Exclude<TextActionRoute, { provider: "chatgpt" }>;
function selectedFetch(
  userId: string,
  action: string,
  route: CompletionRoute,
): typeof fetch {
  return async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    if (route.provider === "agents" || route.provider === "codex")
      return agentCompletion(
        userId,
        action,
        body,
        init?.signal,
        submittedItems(init?.headers),
        route.provider,
      );
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${env.OPENROUTER_API_KEY}`);
    headers.set("Content-Type", "application/json");
    headers.set("x-inbox-zero-feature", action);
    const model =
      route.provider === "openrouter" ? route.model : "openrouter/free";
    const {
      models: _models,
      reasoning: _reasoning,
      provider: _provider,
      ...payload
    } = body;
    // Keep an explicit request for a direct answer. Dropping it lets a
    // reasoning model spend the whole output allowance before emitting JSON.
    if (_reasoning?.enabled === false && route.provider === "free")
      payload.reasoning = { enabled: false };
    if (route.provider === "openrouter") {
      headers.set(
        "x-1a2o-model-signature",
        createHmac("sha256", env.INTERNAL_API_KEY!).update(model).digest("hex"),
      );
    }
    return fetch(`${gateway}/chat/completions`, {
      ...init,
      headers,
      body: JSON.stringify({ ...payload, model }),
    });
  };
}

export async function actionModel(
  userId: string | undefined,
  action: string,
  useChatSelection?: boolean,
): Promise<SelectModel | undefined> {
  const route = await textActionRoute(userId, action, useChatSelection);
  if (!userId || !route) return;
  if (route.provider === "chatgpt")
    return chatGPTModel(userId, route.model, { feature: action });
  const modelName =
    route.provider === "openrouter"
      ? route.model
      : route.provider === "free"
        ? "openrouter/free"
        : route.provider;
  const model = createOpenAI({
    apiKey: "local",
    fetch: selectedFetch(userId, action, route),
  }).chat(modelName);
  return {
    model,
    modelName,
    provider:
      route.provider === "agents" || route.provider === "codex"
        ? route.provider
        : "openrouter",
    hasUserApiKey: true,
    fallbackModels: [],
  };
}

// Direct workspace actions use the chat-completions wire format, including named function calls.
export async function actionCompletion(
  userId: string,
  url: string,
  init: RequestInit,
) {
  const action = new Headers(init.headers).get("x-inbox-zero-feature") ?? "";
  const route = await textActionRoute(userId, action);
  if (!route) return fetch(url, init);
  if (route.provider !== "chatgpt")
    return selectedFetch(userId, action, route)(url, init);
  const selected = await chatGPTModel(userId, route.model, {
    feature: action,
    items: submittedItems(init.headers),
  });
  if (!selected) throw new Error("Reconnect ChatGPT in Settings.");
  const body = JSON.parse(String(init.body));
  type FunctionSpec = {
    name: string;
    description?: string;
    parameters: Parameters<typeof jsonSchema>[0];
  };
  const tools = Object.fromEntries(
    (body.tools ?? []).map(({ function: spec }: { function: FunctionSpec }) => [
      spec.name,
      tool({
        description: spec.description,
        inputSchema: jsonSchema(spec.parameters),
      }),
    ]),
  );
  const format = body.response_format;
  const result = await generateText({
    model: selected.model,
    providerOptions: selected.providerOptions,
    messages: body.messages as ModelMessage[],
    tools,
    toolChoice: body.tool_choice?.function
      ? { type: "tool", toolName: body.tool_choice.function.name }
      : body.tool_choice,
    ...(format?.type === "json_schema"
      ? {
          output: Output.object({
            schema: jsonSchema(format.json_schema.schema),
          }),
        }
      : format?.type === "json_object"
        ? { output: Output.json() }
        : {}),
    maxOutputTokens: body.max_tokens,
    abortSignal: init.signal ?? undefined,
    maxRetries: 0,
  });
  const calls = result.toolCalls.map((call) => ({
    id: call.toolCallId,
    type: "function",
    function: { name: call.toolName, arguments: JSON.stringify(call.input) },
  }));
  return Response.json({
    model: selected.modelName,
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: result.text, tool_calls: calls },
        finish_reason: calls.length ? "tool_calls" : result.finishReason,
      },
    ],
  });
}
