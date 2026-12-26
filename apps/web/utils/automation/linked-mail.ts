import "server-only";
import { z } from "zod";
import { isGoogleProvider } from "@/utils/email/provider-types";
import type { EmailProvider } from "@/utils/email/types";
import { getConnectedEmailAccounts } from "@/utils/email/connected-accounts";
import { createEmailProvider } from "@/utils/email/provider";
import { getEmailForLLM } from "@/utils/get-email-from-message";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";
import type { ParsedMessage } from "@/utils/types";
import { mailEvent } from "./mail-event";
import { messageLabelNames } from "./mail-labels";
import { type ContextQuery, pageCursor, recentWindow } from "./context-query";

export async function linkedMail(
  userId: string,
  query: ContextQuery,
  logger: Logger,
) {
  const { mailboxId, limit } = query;
  const accounts = await getConnectedEmailAccounts({
    userId,
    accountId: mailboxId,
    includeInAllAccounts: !mailboxId,
  });
  if (!accounts.length)
    throw new SafeError(
      mailboxId
        ? "The selected Mail context inbox is unavailable. Reconnect it or choose a different inbox."
        : "Connect an inbox to read Mail context.",
    );
  const eligible = accounts.filter((a) => query.possible({ account: a.email }));
  const window =
    recentWindow<() => Promise<ReturnType<typeof emailRecord>>>(limit);
  const headersOnly =
    !query.uses("text") &&
    !query.uses("any") &&
    (query.filtered || eligible.length > 1);
  const requiredSender = z.email().safeParse(query.requiredValue("email")).data;
  const deadline = Date.now() + 40_000;

  await Promise.all(
    eligible.map(async (account) => {
      const provider = await createEmailProvider({
        emailAccountId: account.id,
        provider: account.provider,
        logger,
      });
      const names = messageLabelNames(provider, query.uses("labels"));
      const advance = pageCursor("Mail");
      let pageToken: string | undefined;
      do {
        if (Date.now() > deadline)
          throw new SafeError(
            "Mail context took too long. Select an inbox or use a more specific filter.",
          );
        const page = await provider.getMessagesWithPagination({
          pageToken,
          maxResults: Math.min(20, query.filtered ? 20 : limit),
          format: headersOnly ? "metadata" : "full",
          ...(requiredSender &&
            isGoogleProvider(account.provider) && {
              query: `from:${requiredSender}`,
            }),
          includeDrafts: false,
        });
        let oldest = Number.POSITIVE_INFINITY;
        for (const message of page.messages) {
          if (excluded(message)) continue;
          const item = await describeMessage(
            message,
            provider,
            account.email,
            names,
          );
          const at = item.time ?? 0;
          oldest = Math.min(oldest, at);
          const key = JSON.stringify([account.id, message.id]);
          if (headersOnly) {
            if (!query.matches(item)) continue;
            // Fetch bodies only for the winners across all inboxes. Recheck
            // filters and folder membership in case the email moved meanwhile.
            window.add(key, at, async () => {
              const full = await provider.getMessage(message.id);
              const current = await describeMessage(
                full,
                provider,
                account.email,
                names,
              );
              if (
                full.id !== message.id ||
                excluded(full) ||
                !query.matches(current)
              )
                throw new SafeError(
                  "An email changed while reading linked content. Try again.",
                );
              return emailRecord(
                full,
                account.email,
                current.direction,
                current.labels,
              );
            });
          } else {
            const record = emailRecord(
              message,
              account.email,
              item.direction,
              item.labels,
            );
            if (query.matches({ ...item, text: record.content }))
              window.add(key, at, async () => record);
          }
        }
        const cutoff = window.cutoff();
        if (!page.nextPageToken || (cutoff !== undefined && oldest <= cutoff))
          break;
        pageToken = advance(page.nextPageToken);
      } while (pageToken);
    }),
  );
  const loads = window.items();
  const records = [];
  for (let i = 0; i < loads.length; i += 5)
    records.push(
      ...(await Promise.all(loads.slice(i, i + 5).map((load) => load()))),
    );
  return records;
}

function excluded(message: ParsedMessage) {
  return message.labelIds?.some((label) =>
    ["DRAFT", "TRASH", "SPAM"].includes(label.toUpperCase()),
  );
}

async function describeMessage(
  message: ParsedMessage,
  provider: EmailProvider,
  email: string,
  names: ReturnType<typeof messageLabelNames>,
) {
  return {
    ...mailEvent(message, email, await names(message)),
    direction: provider.isSentMessage(message) ? "Outgoing" : "Incoming",
  };
}

function emailRecord(
  message: ParsedMessage,
  account: string,
  direction: string,
  labels?: string[],
) {
  // Reuse the AI sanitizer. Do not expose raw HTML, provider headers, file
  // contents or attachment download handles in cross-tab reference data.
  const { date, from, to, cc, subject, content, attachments } = getEmailForLLM(
    message,
    { maxLength: 0 },
  );
  return {
    account,
    date,
    from,
    to,
    cc,
    subject,
    direction,
    labels,
    content,
    attachments: attachments?.map((a) => a.filename),
  };
}
