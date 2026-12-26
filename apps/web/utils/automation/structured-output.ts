import "server-only";
import type { RuleCheck } from "./rule-execution";
import { SafeError } from "@/utils/error";
import {
  prepareContactDetails,
  type PreparedContacts,
} from "@/utils/messages/add-contacts-service";
import { prepareConversationInvite } from "@/utils/messages/invite-service";
import { sharedConversation } from "./prompt-scope";
import type { ThreadEntry } from "./context";
import type { MessageInviteResult } from "@/utils/messages/invite";
import { prepareTaskOutput, type TaskOutput } from "./task-output";
import type { Logger } from "@/utils/logger";
import type { RuleEvent, Workflow, RuleAction } from "./workspace";

export type PreparedResult =
  | { format: "task"; data: TaskOutput }
  | { format: "contacts"; data: PreparedContacts }
  | { format: "invitation"; data: MessageInviteResult; chatId: string };

// A structured prompt can feed any template, just like a text prompt. Evidence
// for writes stays private to this occurrence, outside the AI and journal.
export async function structuredOutput(
  userId: string,
  item: RuleEvent,
  settings: Pick<Workflow, "format" | "prompt" | "historyLimit"> &
    Partial<Pick<Workflow, "actions">>,
  {
    history,
    context,
    previousResult,
    transcript,
  }: {
    history?: ThreadEntry[];
    context?: unknown;
    previousResult?: string;
    transcript?: unknown;
  },
  logger: Logger,
  taskId?: string,
  step?: RuleAction,
  check?: RuleCheck,
  mode?: "preview",
): Promise<RuleEvent> {
  const fromChat = !!item.chatId || !!sharedConversation(settings.actions);
  const reference =
    settings.format === "task" || !fromChat ? transcript : undefined;
  const extra =
    context || previousResult || reference
      ? { context, previousResult, transcript: reference }
      : undefined;
  const now = item.now ?? new Date().toISOString();
  const options = {
    history:
      !mode && fromChat
        ? (history ?? [
            {
              id: item.messageId ?? item.id,
              senderId: "",
              sender: item.sender ?? "",
              outgoing: item.direction === "Outgoing",
              time: item.time ? new Date(item.time).toISOString() : now,
              text: item.sourceText || item.text,
            },
          ])
        : undefined,
    limit: settings.historyLimit,
    text: settings.prompt,
    argument: item.argument,
    extra,
  };
  const original = {
    ...item,
    sourceTitle: item.sourceTitle ?? item.title,
    sourceText: item.sourceText ?? item.text,
  };
  switch (settings.format) {
    case "task": {
      const data = await prepareTaskOutput(
        userId,
        item,
        settings.prompt!,
        logger,
        mode ? undefined : taskId,
        extra,
        step,
        check,
        mode,
      );
      const { deadline, estimatedSeconds } = data.result ?? {};
      const ai = { deadline, estimatedSeconds };
      return {
        ...original,
        prepared: { format: "task", data },
        ai,
        text: JSON.stringify(ai),
      };
    }
    case "contacts": {
      const data = await prepareContactDetails(
        userId,
        mode ? undefined : item.chatId,
        {
          ...options,
          source: {
            id: item.messageId ?? item.id,
            time: now,
            title: item.title,
            text: mode ? item.sourceText || item.text : item.text,
          },
        },
      );
      if (mode && data.extractionError) throw data.extractionError;
      return {
        ...original,
        prepared: { format: "contacts", data },
        ai: data.extraction,
        text: JSON.stringify(data.extraction),
      };
    }
    case "invitation": {
      // The invitation can read a different thread. Keep the trigger's
      // conversation intact for Return to input and every subsequent step.
      const targets = new Set(
        settings.actions
          ?.filter((a) => !a.transform && a.kind === "calendars.invite")
          .map((a) => a.target || item.chatId),
      );
      if (targets.size > 1)
        throw new SafeError(
          "Use a separate writing prompt for each invitation conversation.",
        );
      const chatId = mode
        ? "preview"
        : (targets.values().next().value ?? item.chatId);
      if (!chatId)
        throw new SafeError(
          "Choose a conversation to prepare a meeting invitation.",
        );
      const data = await prepareConversationInvite(
        userId,
        chatId,
        item.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
        mode
          ? {
              ...options,
              sample: {
                title: item.title,
                text: item.sourceText || item.text,
                time: now,
              },
            }
          : options,
      );
      const content =
        data.kind === "invitation"
          ? {
              title: data.proposal.title,
              ai: data.proposal,
              text: JSON.stringify(data.proposal),
            }
          : { ai: { text: data.text }, text: data.text };
      return {
        ...original,
        ...content,
        prepared: { format: "invitation", data, chatId },
      };
    }
    default:
      throw new SafeError("Choose a supported prompt output.");
  }
}
