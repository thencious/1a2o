import "server-only";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
import { SafeError } from "@/utils/error";
import { mailRuleAction } from "@/utils/ai-routing/catalog";
import type { Domain } from "./workspace";

// A condition owns its routing setting and text budget. Adding linked
// evidence or evaluating it on its own does not select a different model.
export const ruleTextLimit = 16_000;
export function matchFeature(source: Domain) {
  switch (source) {
    case "mail":
      return mailRuleAction;
    case "messages":
      return "Messages classification";
    case "calendars":
      return "Calendars classification";
    default:
      return "Workspace rule prompt";
  }
}

export async function ruleCompletion(
  userId: string,
  {
    feature,
    system,
    input,
    maxTokens,
    schema,
  }: {
    feature:
      | ReturnType<typeof matchFeature>
      | "Prompt to rules"
      | "Messages /draft reply"
      | "Messages /add contact extraction"
      | "Messages /invite meeting extraction";
    schema?: { name: string; schema: Record<string, unknown> };
    system: string;
    input: Record<string, unknown>;
    maxTokens: number;
  },
): Promise<unknown> {
  const response = await actionCompletion(
    userId,
    "http://127.0.0.1:3010/api/v1/chat/completions",
    {
      method: "POST",
      signal: AbortSignal.timeout(schema ? 180_000 : 90_000),
      headers: {
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "x-inbox-zero-feature": feature,
        "x-inbox-zero-workload": "interactive",
        "x-inbox-zero-items": "1",
      },
      body: JSON.stringify({
        model:
          process.env.DEFAULT_LLMS?.split(",")[0]?.replace(
            /^openrouter:/,
            "",
          ) || "openrouter/free",
        temperature: 0,
        reasoning: { enabled: false },
        max_tokens: maxTokens,
        response_format: schema
          ? { type: "json_schema", json_schema: { ...schema, strict: true } }
          : { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: JSON.stringify(input) },
        ],
      }),
    },
  ).catch(() => null);
  if (!response?.ok) {
    throw new SafeError(
      feature === "Prompt to rules"
        ? "Could not reach the AI for automation creation. Check your AI settings and try again."
        : `The automation prompt could not run${response ? ` (HTTP ${response.status})` : ""}.${schema ? "" : " No action was taken."}`,
    );
  }
  try {
    const choice = (await response.json()).choices[0];
    if (choice.finish_reason === "length")
      throw new SafeError(
        "The AI response reached its length limit before returning a complete result. Shorten the prompt or choose another model in AI settings.",
      );
    const content = choice.message.content;
    return JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""));
  } catch (error) {
    if (error instanceof SafeError) throw error;
    return null;
  }
}
