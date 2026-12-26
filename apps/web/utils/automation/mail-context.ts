import type { ParsedMessage } from "@/utils/types";
import { internalDateToDate } from "@/utils/date";
import { getEmailForLLM } from "@/utils/get-email-from-message";
import { conversationMessages } from "@/utils/reply-tracker/thread-status-context";
import { matchHistorySize } from "./prompt-scope";
import type { RuleEvent } from "./workspace";

// The two delivery feeds can observe the same email at different times.
// Anchor both reads to that email, even when a newer reply already exists.
export function previousEmails(
  history: ParsedMessage[],
  account: string,
  {
    messageId,
    threadId,
    time,
  }: Pick<RuleEvent, "messageId" | "threadId" | "time">,
) {
  return conversationMessages(history, account).filter((m) => {
    if (
      m.id === messageId ||
      (threadId && m.threadId && m.threadId !== threadId)
    )
      return false;
    const at = internalDateToDate(m.internalDate, {
      fallbackToNow: false,
    }).getTime();
    return !!at && !!time && at <= time;
  });
}

export function emailPreviews(previous: ParsedMessage[]) {
  return previous
    .slice(-matchHistorySize)
    .reverse()
    .map((m) => {
      const { from, date, content } = getEmailForLLM(m, {
        maxLength: 600,
        extractReply: true,
        stripSignature: true,
      });
      return { from, date, content };
    });
}
