import { NextResponse } from "next/server";
import { withError } from "@/utils/middleware";
import { hasCronSecret } from "@/utils/cron";
import { attentionOwner } from "@/utils/attention/store";
import { createEmailProvider } from "@/utils/email/provider";
import prisma from "@/utils/prisma";

export const GET = withError("cron/inbound-health", async (request) => {
  if (!hasCronSecret(request))
    return new Response("Unauthorized", { status: 401 });
  const userId = attentionOwner();
  if (!userId)
    return new Response("Desktop owner unavailable", { status: 503 });
  const accountIds = request.nextUrl.searchParams.getAll("accountId");
  const accounts = await prisma.emailAccount.findMany({
    where: {
      userId,
      ...(accountIds.length ? { id: { in: accountIds } } : {}),
      account: { provider: { in: ["google", "microsoft"] } },
    },
    select: {
      id: true,
      email: true,
      account: { select: { provider: true, disconnectedAt: true } },
    },
  });
  const results = await Promise.all(
    accounts.map(async ({ id, email, account }) => {
      if (accountIds.length && account.disconnectedAt)
        return { id, email, ok: false, needsReconnect: true };
      const read = async () => {
        const provider = await createEmailProvider({
          emailAccountId: id,
          provider: account.provider,
          logger: request.logger,
        });
        await provider.getMailboxSyncPage({
          after: new Date(Date.now() - 30 * 86_400_000),
          limit: 1,
        });
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          read(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("Mailbox read timed out")),
              45_000,
            );
          }),
        ]);
        return { id, email, ok: true };
      } catch {
        return {
          id,
          email,
          ok: false,
          needsReconnect: !!account.disconnectedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return NextResponse.json(
    { accounts: results },
    { headers: { "Cache-Control": "no-store" } },
  );
});
