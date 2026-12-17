import type { Logger } from "@/utils/logger";
import prisma from "@/utils/prisma";

export async function saveCalendarTokens({
  tokens,
  connectionId,
  emailAccountId,
  provider,
  previousRefreshToken,
  expectedExpiresAt,
  logger,
}: {
  tokens: {
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: Date | null;
  };
  connectionId?: string | null;
  emailAccountId: string;
  provider: "google" | "microsoft";
  previousRefreshToken: string;
  expectedExpiresAt: number | null;
  logger: Logger;
}) {
  if (!tokens.accessToken) {
    logger.warn("No access token to save for calendar connection", {
      connectionId,
    });
    return;
  }

  try {
    const scope = { emailAccountId, provider };
    let target: { id: string; updatedAt?: Date };
    if (connectionId) {
      target = { id: connectionId };
    } else {
      // Refresh tokens are randomized ciphertext at rest. Compare the
      // decrypted fields within this mailbox, then guard against a reconnect.
      const candidates = await prisma.calendarConnection.findMany({
        where: scope,
        select: { id: true, refreshToken: true, updatedAt: true },
      });
      const matches = candidates.filter(
        (row) => row.refreshToken === previousRefreshToken,
      );
      if (matches.length !== 1) {
        logger.warn(
          "Could not identify a unique calendar for token refresh",
          scope,
        );
        return;
      }
      const { id, updatedAt } = matches[0];
      target = { id, updatedAt };
    }
    const result = await prisma.calendarConnection.updateMany({
      where: {
        ...scope,
        ...target,
        expiresAt: getExpectedExpiresAtWhere(expectedExpiresAt),
      },
      data: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: tokens.expiresAt ?? null,
      },
    });

    if (result.count === 0) {
      logger.info("Skipped stale calendar token update", {
        connectionId: target.id,
      });
      return { status: "conflict" as const };
    }

    logger.info("Calendar tokens saved successfully", {
      connectionId: target.id,
    });
    return { status: "saved" as const };
  } catch (error) {
    logger.error("Failed to save calendar tokens", { error, connectionId });
    throw error;
  }
}

function getExpectedExpiresAtWhere(expectedExpiresAt: number | null) {
  if (!expectedExpiresAt) return null;

  return {
    gte: new Date(expectedExpiresAt),
    lt: new Date(expectedExpiresAt + 1),
  };
}
