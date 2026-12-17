import type { ToolExecuteFunction } from "ai";

// These tests expect one final value, not a stream of incremental results.
export async function executeTool<Input, Output>(
  tool: {
    execute?: ToolExecuteFunction<Input, Output, Record<string, unknown>>;
  },
  input: NoInfer<Input>,
): Promise<Output> {
  if (!tool.execute) throw new Error("The tool has no execute handler");
  const result = await tool.execute(input, {
    toolCallId: "test",
    messages: [],
    context: {},
  });
  if (isStream(result))
    throw new Error("Expected one tool result, received a stream");
  return result;
}

function isStream<T>(value: T | AsyncIterable<T>): value is AsyncIterable<T> {
  return (
    typeof value === "object" && value !== null && Symbol.asyncIterator in value
  );
}
