import { commandPrompt } from "./command-prompts";
import { ruleCompletion } from "@/utils/automation/rule-completion";
import "server-only";
import { z } from "zod";
import { getConversationInviteContext } from "@/utils/beeper/service";
import { contactDirectory } from "@/utils/contacts/directory";
import { updateSavedContacts } from "@/utils/contacts/local-store";
import {
  applyContactExtraction,
  contactExtraction,
} from "@/utils/contacts/conversation-extraction";
import { lastConversationLines, type InviteLine } from "./invite";
import { SafeError } from "@/utils/error";

export async function addConversationContacts(
  userId: string,
  chatId: string,
  options: { limit?: number; text?: string; argument?: string } = {},
) {
  return savePreparedContacts(
    userId,
    await prepareContactDetails(userId, chatId, options),
    true,
  );
}

export type PreparedContacts = Awaited<
  ReturnType<typeof prepareContactDetails>
>;
export async function prepareContactDetails(
  userId: string,
  chatId: string | undefined,
  options: {
    limit?: number;
    text?: string;
    argument?: string;
    extra?: unknown;
    history?: InviteLine[];
    source?: { title: string; text: string; id: string; time: string };
  },
) {
  const limit = options.limit ?? 100;
  const context =
    chatId && (limit || options.history)
      ? await getConversationInviteContext(
          userId,
          chatId,
          options.history ? 0 : limit,
        )
      : undefined;
  const lines = options.history
    ? lastConversationLines(options.history, Number.POSITIVE_INFINITY)
    : context
      ? lastConversationLines(context.messages, limit)
      : options.source
        ? [
            {
              id: options.source.id,
              senderId: "",
              sender: "",
              time: options.source.time,
              outgoing: false,
              text: [options.source.title, options.source.text].join("\n"),
            },
          ]
        : [];
  const participants = context?.participants ?? [];
  const title = context?.title ?? options.source?.title;
  if (lines.reduce((size, line) => size + line.text.length, 0) > 100_000)
    throw new SafeError(
      "The selected context is too long for one contact import. No contacts were changed.",
    );
  let extraction: z.infer<typeof contactExtraction> = { contacts: [] };
  let extractionError: Error | undefined;
  if (lines.length) {
    try {
      const result = await ruleCompletion(userId, {
        feature: "Messages /add contact extraction",
        maxTokens: 8192,
        schema: {
          name: "conversation_contacts",
          schema: z.toJSONSchema(contactExtraction),
        },
        system: commandPrompt("contacts.extract", options.text),
        input: {
          title,
          userGuidance: options.argument,
          participants,
          lines,
          context: options.extra,
        },
      });
      const parsed = contactExtraction.safeParse(result);
      if (!parsed.success)
        throw new SafeError(
          "The AI did not return usable contact information.",
        );
      extraction = parsed.data;
    } catch (error) {
      extractionError =
        error instanceof Error
          ? error
          : new SafeError("Contact extraction failed.");
    }
  }
  const profile = context
    ? { title: context.title, type: context.type, accountId: context.accountId }
    : undefined;
  return { extraction, lines, participants, profile, extractionError };
}

// Only this action writes. The prompt result can be consumed by another
// destination without modifying the address book.
export async function savePreparedContacts(
  userId: string,
  prepared: PreparedContacts,
  includeProfiles: boolean,
) {
  const { extraction, lines, participants, profile, extractionError } =
    prepared;
  if (extractionError && !includeProfiles) throw extractionError;
  const result = await updateSavedContacts(userId, async (stored) => {
    const directory = await contactDirectory(userId);
    const applied = applyContactExtraction(
      directory.accounts,
      stored,
      extraction,
      lines,
      participants,
      profile,
      includeProfiles,
    );
    if (extractionError) {
      if (!applied.profiles) throw extractionError;
      applied.warnings.push(
        "Participant profile information was saved. Reading additional details failed. Try the automation again later.",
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
