import "server-only";
import { createEmailProvider } from "@/utils/email/provider";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";
import prisma from "@/utils/prisma";

export async function ruleMailbox(
  userId: string,
  accountId: string | undefined,
) {
  if (!accountId)
    throw new SafeError("Choose a mailbox or select an email first.");
  const account = await prisma.emailAccount.findFirst({
    where: { id: accountId, userId },
    select: {
      id: true,
      userId: true,
      email: true,
      account: { select: { provider: true } },
    },
  });
  if (!account) throw new SafeError("Choose a connected mailbox.");
  return account;
}

export function mailboxProvider(
  account: Awaited<ReturnType<typeof ruleMailbox>>,
  logger: Logger,
) {
  return createEmailProvider({
    emailAccountId: account.id,
    provider: account.account.provider,
    logger,
  });
}
