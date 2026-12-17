import { commandPrompt } from "./command-prompts";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
import "server-only";
import { SafeError } from "@/utils/error";
import { assertBeeperOwner } from "@/utils/beeper/connection";
import { combinedHistory } from "./combined-history";

export async function generateConversationDraft(
  userId: string,
  chatId: string,
  requirements: string,
  options: { limit?: number; text?: string } = {},
) {
  assertBeeperOwner(userId);
  const page = await combinedHistory(userId, chatId);
  const recent = page.items
    .filter((m) => !m.deleted && (m.text.trim() || m.attachments.length))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    .slice(-(options.limit ?? 50));
  if (!recent.length && !requirements.trim())
    throw new SafeError(
      "This conversation has no messages to draft from yet. Add instructions after /draft.",
    );
  const transcript = recent.map((m) => ({
    speaker: m.outgoing ? "me" : "participant",
    name: m.sender,
    text: m.text.slice(0, 1600),
    attachments: m.attachments.map((a) => a.name).slice(0, 4),
  }));
  const response = await actionCompletion(
    userId,
    "http://127.0.0.1:3010/api/v1/chat/completions",
    {
      method: "POST",
      signal: AbortSignal.timeout(120_000),
      headers: {
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "x-inbox-zero-feature": "Messages /draft reply",
        "x-inbox-zero-items": "1",
      },
      body: JSON.stringify({
        model: "nvidia/nemotron-3.5-super-vl:free",
        max_tokens: 3072,
        messages: [
          {
            role: "system",
            content: commandPrompt("messages.reply", options.text),
          },
          {
            role: "user",
            content: JSON.stringify({ transcript, requirements }),
          },
        ],
      }),
    },
  );
  if (!response.ok)
    throw new SafeError(
      response.status === 429
        ? "The AI request limit was reached. Try drafting again later."
        : "The AI service could not generate a reply. Try /draft again.",
    );
  const result = await response.json();
  const content = result?.choices?.[0]?.message?.content;
  if (
    typeof content !== "string" ||
    !content.trim() ||
    result.choices[0].finish_reason === "length"
  )
    throw new SafeError(
      "The AI service did not return a complete draft. Try /draft again.",
    );
  return { text: content.trim() };
}
