import { describe, expect, it, vi } from "vitest";
import prisma from "@/utils/__mocks__/prisma";
import { getProviderMailbox } from "@/utils/email-account-client";
import { createEmailProvider } from "@/utils/email/provider";
import { createScopedLogger } from "@/utils/logger";

const { google, microsoft } = vi.hoisted(() => ({
  google: vi.fn(async () => ({})),
  microsoft: vi.fn(async () => ({})),
}));

vi.mock("@/utils/prisma");
vi.mock("@/utils/email/rate-limit", () => ({
  assertProviderNotRateLimited: vi.fn(),
}));
vi.mock("@/utils/email/provider-health", () => ({
  recordEmailAccountProviderIssue: vi.fn(),
}));
vi.mock("@/utils/gmail/client", () => ({ getGmailClientWithRefresh: google }));
vi.mock("@/utils/outlook/client", () => ({
  getOutlookClientWithRefresh: microsoft,
}));
vi.mock("@/utils/email/google", () => ({ GmailProvider: class {} }));
vi.mock("@/utils/email/microsoft", () => ({ OutlookProvider: class {} }));

const logger = createScopedLogger("provider-connection-test");

describe("request-scoped email connections", () => {
  it.each([
    ["google", google],
    ["microsoft", microsoft],
  ] as const)("uses the owner's %s snapshot without a second token lookup", async (provider, client) => {
    const expires = new Date("2030-04-01T00:00:00Z");
    prisma.emailAccount.findUnique.mockResolvedValueOnce({
      email: "test@example.com",
      account: {
        provider,
        access_token: "test-access",
        refresh_token: "test-refresh",
        expires_at: expires,
      },
    });
    const mailbox = await getProviderMailbox("user-id", "mailbox-id");
    if (!mailbox) throw new Error("Expected a mailbox");
    await createEmailProvider({ connection: mailbox.connection, logger });
    expect(prisma.emailAccount.findUnique).toHaveBeenCalledOnce();
    expect(prisma.emailAccount.findUnique).toHaveBeenCalledWith({
      where: { id: "mailbox-id", userId: "user-id" },
      select: {
        email: true,
        account: {
          select: {
            provider: true,
            access_token: true,
            refresh_token: true,
            expires_at: true,
            scope: true,
          },
        },
      },
    });
    expect(client).toHaveBeenCalledWith({
      logger,
      emailAccountId: "mailbox-id",
      accessToken: "test-access",
      refreshToken: "test-refresh",
      expiresAt: expires.getTime(),
    });
  });

  it("refuses to issue an unscoped lookup for missing identity", async () => {
    await expect(getProviderMailbox("", "account")).resolves.toBeNull();
    await expect(getProviderMailbox("user", "")).resolves.toBeNull();
    expect(prisma.emailAccount.findUnique).not.toHaveBeenCalled();
  });
});
