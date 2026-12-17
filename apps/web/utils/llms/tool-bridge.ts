import type { Tool, ToolSet } from "ai";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import type { ResolvedModel } from "@/utils/llms/model";
import { Provider } from "@/utils/llms/config";
import { createClaudeCodeLanguageModelWithBridgedTools } from "@/utils/llms/cli-provider";
import { enforceSensitiveToolOutputPolicy } from "@/utils/llms/sensitive-content";
import { resolveSensitiveDataPolicy } from "@/utils/dlp/policy.server";
import { createScopedLogger } from "@/utils/logger";
import type { GenerationContext } from "./types";

const logger = createScopedLogger("llms");

export async function prepareTools<T extends Record<string, Tool>>({
  candidate,
  context,
  tools,
  policy,
  activeTools,
  abortSignal,
}: {
  candidate: ResolvedModel;
  context: GenerationContext;
  tools?: T;
  policy?: string | null;
  activeTools?: string[];
  abortSignal?: AbortSignal;
}) {
  const safeTools = protectTools({
    tools,
    policy,
    abortSignal,
    label: context.label,
    userId: context.userId,
    emailAccountId: context.emailAccountId,
  });
  return bridgeClaudeCodeToolsIfNeeded({
    provider: candidate.provider,
    modelName: candidate.modelName,
    model: candidate.model,
    tools: safeTools,
    activeTools,
  });
}

// The Claude Code CLI provider drops AI SDK tools at the LanguageModelV4
// boundary. Route tool-bearing calls through the package's MCP bridge so the
// CLI can execute them locally; clear `tools` so the AI SDK does not also try
// to drive them. No-op for every other provider and for tool-less calls.
async function bridgeClaudeCodeToolsIfNeeded<T extends Record<string, Tool>>({
  provider,
  modelName,
  model,
  tools,
  activeTools,
}: {
  provider: string;
  modelName: string;
  model: LanguageModelV4;
  tools: T | undefined;
  activeTools?: Array<string>;
}): Promise<{
  model: LanguageModelV4;
  tools: T | undefined;
  bridged: boolean;
}> {
  if (provider !== Provider.CLAUDE_CODE)
    return { model, tools, bridged: false };
  if (!tools || Object.keys(tools).length === 0) {
    return { model, tools, bridged: false };
  }

  const activeToolSet =
    activeTools === undefined ? undefined : new Set(activeTools);
  const toolsToBridge =
    activeToolSet === undefined
      ? tools
      : (Object.fromEntries(
          Object.entries(tools).filter(([name]) => activeToolSet.has(name)),
        ) as T);

  if (Object.keys(toolsToBridge).length === 0) {
    return { model, tools: undefined, bridged: true };
  }

  const bridged = await createClaudeCodeLanguageModelWithBridgedTools({
    modelName,
    tools: toolsToBridge as unknown as Record<
      string,
      {
        description?: string;
        inputSchema: unknown;
        execute?: (input: never, options?: unknown) => unknown;
      }
    >,
  });
  return { model: bridged, tools: undefined, bridged: true };
}

function protectTools<TTools extends ToolSet | undefined>({
  tools,
  abortSignal,
  policy,
  label,
  userId,
  emailAccountId,
}: {
  tools: TTools;
  abortSignal?: AbortSignal;
  policy?: string | null;
  label: string;
  userId?: string;
  emailAccountId: string;
}): TTools {
  if (!tools) return tools;
  const filterOutput = resolveSensitiveDataPolicy(policy) !== "ALLOW";
  if (!abortSignal && !filterOutput) return tools;

  const protectedTools: ToolSet = { ...tools };

  for (const [toolName, toolDefinition] of Object.entries(protectedTools)) {
    const execute = toolDefinition.execute;
    if (!execute) continue;

    protectedTools[toolName] = {
      ...toolDefinition,
      execute(
        input: Parameters<NonNullable<typeof execute>>[0],
        options: Parameters<NonNullable<typeof execute>>[1],
      ) {
        // The SDK can still dispatch emitted calls after the stream is aborted.
        abortSignal?.throwIfAborted();
        const output = execute.call(toolDefinition, input, options);
        if (!filterOutput) return output;

        if (isAsyncIterable(output)) {
          return enforceSensitiveToolOutputStream({
            output,
            policy,
            label,
            toolName,
            userId,
            emailAccountId,
          });
        }

        return Promise.resolve(output).then((resolvedOutput) =>
          enforceSensitiveToolOutputPolicy({
            output: resolvedOutput,
            policy,
            logger,
            label: `${label}:${toolName}`,
            userId,
            emailAccountId,
          }),
        );
      },
    } as ToolSet[string];
  }

  return protectedTools as TTools;
}

async function* enforceSensitiveToolOutputStream({
  output,
  policy,
  label,
  toolName,
  userId,
  emailAccountId,
}: {
  output: AsyncIterable<unknown>;
  policy?: string | null;
  label: string;
  toolName: string;
  userId?: string;
  emailAccountId: string;
}) {
  for await (const item of output) {
    yield enforceSensitiveToolOutputPolicy({
      output: item,
      policy,
      logger,
      label: `${label}:${toolName}`,
      userId,
      emailAccountId,
    });
  }
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return (
    typeof value === "object" && value !== null && Symbol.asyncIterator in value
  );
}
