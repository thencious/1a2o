import { commandPrompt } from "./command-prompts";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
import "server-only";
import { z } from "zod";
import { getConversationInviteContext } from "@/utils/beeper/service";
import { contactDirectory } from "@/utils/contacts/directory";
import { updateSavedContacts } from "@/utils/contacts/local-store";
import {
  applyContactExtraction,
  contactExtraction,
} from "@/utils/contacts/conversation-extraction";
import { lastConversationLines } from "./invite";
import { SafeError } from "@/utils/error";

export async function addConversationContacts(
  userId: string,
  chatId: string,
  options: { limit?: number; text?: string } = {},
) {
  const limit = options.limit ?? 100;
  const context = await getConversationInviteContext(userId, chatId, limit);
  const lines = lastConversationLines(context.messages, limit);
  if (lines.reduce((size, line) => size + line.text.length, 0) > 100_000)
    throw new SafeError(
      `The last ${limit} lines are too long for one contact import. No contacts were changed.`,
    );
  let extraction: z.infer<typeof contactExtraction> = { contacts: [] };
  let extractionError: Error | undefined;
  if (lines.length) {
    try {
      extraction = await extractConversationContacts(
        userId,
        context,
        lines,
        options,
      );
    } catch (error) {
      extractionError =
        error instanceof Error
          ? error
          : new SafeError("Contact extraction failed.");
    }
  }
  const result = await updateSavedContacts(userId, async (stored) => {
    const directory = await contactDirectory(userId);
    const applied = applyContactExtraction(
      directory.accounts,
      stored,
      extraction,
      lines,
      context.participants,
      {
        title: context.title,
        type: context.type,
        accountId: context.accountId,
      },
    );
    if (extractionError) {
      if (!applied.profiles) throw extractionError;
      applied.warnings.push(
        "Participant profile information was saved; reading additional details from messages failed. Try /add again later for those details.",
      );
    }
    return applied;
  });
  return {
    created: result.created,
    updated: result.updated,
    warnings: result.warnings,
    lines: lines.length,
    profiles: result.profiles,
  };
}

async function extractConversationContacts(
  userId: string,
  context: Awaited<ReturnType<typeof getConversationInviteContext>>,
  lines: ReturnType<typeof lastConversationLines>,
  options: { text?: string },
) {
  const response = await actionCompletion(
    userId,
    "http://127.0.0.1:3010/api/v1/chat/completions",
    {
      method: "POST",
      signal: AbortSignal.timeout(180_000),
      headers: {
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "x-inbox-zero-feature": "Messages /add contact extraction",
        "x-inbox-zero-items": "1",
      },
      body: JSON.stringify({
        model: "nvidia/nemotron-3.5-super-vl:free",
        max_tokens: 8192,
        temperature: 0,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "conversation_contacts",
            strict: true,
            schema: z.toJSONSchema(contactExtraction),
          },
        },
        messages: [
          {
            role: "system",
            content: commandPrompt("contacts.extract", options.text),
          },
          {
            role: "user",
            content: JSON.stringify({
              title: context.title,
              participants: context.participants,
              lines,
            }),
          },
        ],
      }),
    },
  );
  if (!response.ok)
    throw new SafeError(
      `Contact extraction failed (HTTP ${response.status}). No contacts were changed.`,
    );
  let extraction: z.infer<typeof contactExtraction>;
  try {
    const data = await response.json();
    extraction = contactExtraction.parse(
      JSON.parse(data.choices?.[0]?.message?.content ?? ""),
    );
  } catch {
    throw new SafeError(
      "The AI did not return usable contact information. No contacts were changed.",
    );
  }
  return extraction;
}
