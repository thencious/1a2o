import prisma from "@/utils/prisma";
import type { Logger } from "@/utils/logger";
import type { Account } from "@/generated/prisma/client";

const loadClient = {
  google: () => import("@/utils/gmail/client"),
  microsoft: () => import("@/utils/outlook/client"),
};

const tokenFields = {
  access_token: true,
  refresh_token: true,
  expires_at: true,
  scope: true,
} as const;

export type ProviderConnection = {
  emailAccountId: string;
  provider: string;
  tokens: ReturnType<typeof tokenDetails>;
};

type Mailbox = {
  emailAccountId: string;
  logger: Logger;
  tokens?: ProviderConnection["tokens"];
};

// Authorization, provider and credentials come from one owner-scoped query.
// Keep this snapshot in the request's call stack and out of the account cache.
export async function getProviderMailbox(
  userId: string,
  emailAccountId: string,
) {
  if (!userId || !emailAccountId) return null;
  const mailbox = await prisma.emailAccount.findUnique({
    where: { id: emailAccountId, userId },
    select: {
      email: true,
      account: { select: { provider: true, ...tokenFields } },
    },
  });
  if (!mailbox?.email) return null;
  return {
    email: mailbox.email,
    connection: {
      emailAccountId,
      provider: mailbox.account.provider,
      tokens: tokenDetails(mailbox.account),
    } satisfies ProviderConnection,
  };
}

async function credentials(options: Mailbox) {
  const tokens = options.tokens ?? (await getTokens(options));
  return {
    tokens,
    params: {
      emailAccountId: options.emailAccountId,
      logger: options.logger,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || "",
      expiresAt: tokens.expiresAt,
    },
  };
}

// Loading one mailbox must not initialize the other provider's SDK.
async function gmailClient(options: Mailbox) {
  const [{ tokens, params }, api] = await Promise.all([
    credentials(options),
    loadClient.google(),
  ]);
  const gmail = await api.getGmailClientWithRefresh(params);
  return { gmail, tokens, api };
}

async function outlookClient(options: Mailbox) {
  const [{ tokens, params }, api] = await Promise.all([
    credentials(options),
    loadClient.microsoft(),
  ]);
  const outlook = await api.getOutlookClientWithRefresh(params);
  return { outlook, tokens, api };
}

export async function getGmailClientForEmail(options: Mailbox) {
  return (await gmailClient(options)).gmail;
}

export async function getGmailAndAccessTokenForEmail(options: Mailbox) {
  const { gmail, tokens, api } = await gmailClient(options);
  return { gmail, tokens, accessToken: api.getAccessTokenFromClient(gmail) };
}

export async function getOutlookClientForEmail(options: Mailbox) {
  return (await outlookClient(options)).outlook;
}

export async function getOutlookAndAccessTokenForEmail(options: Mailbox) {
  const { outlook, tokens, api } = await outlookClient(options);
  return {
    outlook,
    tokens,
    accessToken: api.getAccessTokenFromClient(outlook),
  };
}

async function getTokens({ emailAccountId }: { emailAccountId: string }) {
  const emailAccount = await prisma.emailAccount.findUnique({
    where: { id: emailAccountId },
    select: { account: { select: tokenFields } },
  });
  return tokenDetails(emailAccount?.account);
}

function tokenDetails(account?: Pick<Account, keyof typeof tokenFields>) {
  return {
    accessToken: account?.access_token,
    refreshToken: account?.refresh_token,
    expiresAt: account?.expires_at?.getTime() ?? null,
    scope: account?.scope,
  };
}
