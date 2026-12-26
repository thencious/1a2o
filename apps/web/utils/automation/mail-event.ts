import { listensFor } from "./trigger-logic";
import "server-only";
import { extractEmailAddress, extractNameFromEmail } from "@/utils/email";
import type { EmailForAction } from "@/utils/ai/types";
import { internalDateToDate } from "@/utils/date";
import type { Observed } from "./events";
import { hashId, type WorkflowConfig } from "./workspace-store";
import { couldMatchFilters, type RuleEvent } from "./workspace";

export function mailEvent(
  mail: EmailForAction,
  account: string,
  labels?: string[],
): RuleEvent {
  return {
    id: hashId(account, mail.id),
    itemId: mail.id,
    ...(labels && { labels }),
    messageId: mail.id,
    threadId: mail.threadId,
    title: mail.headers.subject || "(no subject)",
    text: (mail.textPlain || mail.snippet || "").slice(0, 8000),
    sender: extractNameFromEmail(mail.headers.from || ""),
    email: extractEmailAddress(mail.headers.from || ""),
    account,
    time:
      internalDateToDate(mail.internalDate, {
        fallbackToNow: false,
      }).getTime() || undefined,
  };
}

type Direction = "Incoming" | "Outgoing";

export function mailObservations(
  mail: EmailForAction,
  account: { id: string; email: string },
  direction: Direction,
  time: number,
  labels?: string[],
): Observed[] {
  const item = {
    ...mailEvent(mail, account.email, labels),
    mailboxId: account.id,
    direction,
    time,
  };
  if (direction === "Incoming") return [{ trigger: "mail.received", item }];
  const events: Observed[] = [];
  if (mail.threadId && mail.id)
    events.push({
      trigger: "mail.inbox",
      deferred: "thread",
      item: { ...item, mailStage: "Live" },
    });
  events.push({ trigger: "mail.sent", item });
  return events;
}

// Never poll the sent folder for a rule scoped to incoming mail, a different
// mailbox, or items that predate the first interested rule.
export function sentMailSince(
  config: WorkflowConfig | undefined,
  account: string,
  mailboxId?: string,
) {
  if (!config?.enabled) return;
  const known = { account, direction: "Outgoing", mailStage: "Live" };
  const candidates = config.rules.flatMap((rule) => {
    if (!rule.enabled || (rule.mailboxId && rule.mailboxId !== mailboxId))
      return [];
    const since = config.since[rule.id] ?? 0;
    return (["mail.sent", "mail.inbox"] as const)
      .filter((t) => listensFor(rule, t) && couldMatchFilters(rule, known, t))
      .map((t) =>
        t === "mail.inbox" ? Math.max(since, config.sentFrom ?? 0) : since,
      );
  });
  return candidates.length ? Math.min(...candidates) : undefined;
}
