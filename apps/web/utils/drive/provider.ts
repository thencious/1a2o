import { z } from "zod";
import { env } from "@/env";
import type { DriveAccess } from "@/utils/drive/connection";
import { MICROSOFT_DRIVE_SCOPES } from "@/utils/drive/scopes";
import type { DriveProvider, DriveProviderType } from "@/utils/drive/types";
import {
  isGoogleProvider,
  isMicrosoftProvider,
} from "@/utils/email/provider-types";
import { SafeError } from "@/utils/error";
import { getGoogleOauthTokenUrl } from "@/utils/gmail/oauth";
import type { Logger } from "@/utils/logger";
import { requestMicrosoftToken } from "@/utils/outlook/oauth";
import prisma from "@/utils/prisma";
import { shareInFlight } from "@/utils/storage/operations";

// Draft and rule code is shared by every workspace. Only load a Drive SDK
// when an operation actually needs files from that provider.
const loadGoogle = () => import("@/utils/drive/providers/google");
const loadMicrosoft = () => import("@/utils/drive/providers/microsoft");

const refreshBufferMs = 5 * 60 * 1000;
const reconnect =
  "Unable to access your drive. Please reconnect your drive and try again.";
const tokenResponse = z.object({
  access_token: z.string().min(1).optional(),
  refresh_token: z.string().nullish(),
  expires_in: z.coerce.number().finite().nullish(),
  error: z.string().optional(),
});

export async function createDriveProviderWithRefresh(
  connection: DriveAccess,
  logger: Logger,
): Promise<DriveProvider> {
  const { provider, accessToken, refreshToken, expiresAt } = connection;
  if (!refreshToken) throw new SafeError(reconnect);
  if (!isGoogleProvider(provider) && !isMicrosoftProvider(provider)) {
    throw new Error(`Unsupported drive provider: ${provider}`);
  }

  const valid =
    accessToken &&
    expiresAt &&
    expiresAt.getTime() > Date.now() + refreshBufferMs;
  const token = valid
    ? accessToken
    : await refreshDriveToken(connection, provider, refreshToken, logger);
  if (isGoogleProvider(provider)) {
    const { GoogleDriveProvider } = await loadGoogle();
    return new GoogleDriveProvider(token, logger);
  }
  const { OneDriveProvider } = await loadMicrosoft();
  return new OneDriveProvider(token, logger);
}

const refreshDriveToken = shareInFlight(
  exchangeDriveToken,
  ({ id, emailAccountId, provider, updatedAt }) =>
    JSON.stringify([emailAccountId, id, provider, updatedAt]),
);

async function exchangeDriveToken(
  { id, emailAccountId, updatedAt }: DriveAccess,
  provider: DriveProviderType,
  refreshToken: string,
  logger: Logger,
) {
  const response = await requestToken(provider, refreshToken);
  const parsed = tokenResponse.safeParse(
    await response.json().catch(() => null),
  );
  const tokens = parsed.data;
  // A reconnect may have changed which Drive account this row represents.
  const where = { id, emailAccountId, provider, updatedAt };
  if (!response.ok || !tokens?.access_token) {
    const rejected =
      (response.status === 400 || response.status === 401) &&
      (tokens?.error === "invalid_grant" ||
        tokens?.error === "interaction_required");
    logger.warn("Drive token refresh failed", {
      connectionId: id,
      provider,
      status: response.status,
      rejected,
    });
    if (rejected) {
      const result = await prisma.driveConnection.updateMany({
        where,
        data: { isConnected: false },
      });
      if (result.count) throw new SafeError(reconnect);
    }
    throw new SafeError(
      "Unable to refresh your drive. Please try again shortly.",
    );
  }

  const result = await prisma.driveConnection.updateMany({
    where,
    data: {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || undefined,
      expiresAt:
        tokens.expires_in == null
          ? null
          : new Date(Date.now() + tokens.expires_in * 1000),
      isConnected: true,
    },
  });
  if (!result.count)
    throw new SafeError("The drive connection changed. Please try again.");
  return tokens.access_token;
}

function requestToken(provider: DriveProviderType, refreshToken: string) {
  const grant = { refresh_token: refreshToken, grant_type: "refresh_token" };
  if (isMicrosoftProvider(provider)) {
    if (!env.MICROSOFT_CLIENT_ID || !env.MICROSOFT_CLIENT_SECRET) {
      throw new Error("Microsoft login not enabled - missing credentials");
    }
    return requestMicrosoftToken({
      ...grant,
      client_id: env.MICROSOFT_CLIENT_ID,
      client_secret: env.MICROSOFT_CLIENT_SECRET,
      scope: MICROSOFT_DRIVE_SCOPES.join(" "),
    });
  }
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new Error("Google login not enabled - missing credentials");
  }
  return fetch(getGoogleOauthTokenUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      ...grant,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
    }),
  });
}
