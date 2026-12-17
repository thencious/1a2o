import type { calendar_v3 } from "@googleapis/calendar";
import { env } from "@/env";
import type { Logger } from "@/utils/logger";
import { CALENDAR_SCOPES as GOOGLE_CALENDAR_SCOPES } from "@/utils/gmail/scopes";
import { isInvalidGrantError, SafeError } from "@/utils/error";
import {
  getGoogleApiRootUrl,
  getGoogleOauthClientOptions,
} from "@/utils/gmail/oauth";
import { saveCalendarTokens } from "@/utils/calendar/save-calendar-tokens";
import { markCalendarAuthorizationExpired } from "@/utils/calendar/mark-authorization-expired";

const loadCalendar = () => import("@googleapis/calendar");

export async function getCalendarOAuth2Client() {
  const { auth } = await loadCalendar();
  return new auth.OAuth2(
    getGoogleOauthClientOptions(
      env.GOOGLE_CALENDAR_REDIRECT_URI ??
        `${env.NEXT_PUBLIC_BASE_URL}/api/google/calendar/callback`,
    ),
  );
}

export const getCalendarClientWithRefresh = async ({
  accessToken,
  refreshToken,
  expiresAt,
  emailAccountId,
  connectionId,
  logger,
}: {
  accessToken?: string | null;
  refreshToken: string | null;
  expiresAt: number | null;
  emailAccountId: string;
  connectionId?: string | null;
  logger: Logger;
}): Promise<calendar_v3.Calendar> => {
  if (!refreshToken) {
    logger.error("No refresh token", { emailAccountId });
    throw new SafeError("No refresh token");
  }

  const { auth: google, calendar } = await loadCalendar();
  const valid = accessToken && expiresAt && expiresAt > Date.now();
  const auth = new google.OAuth2(getGoogleOauthClientOptions());
  auth.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken,
    expiry_date: valid ? expiresAt : undefined,
    scope: GOOGLE_CALENDAR_SCOPES.join(" "),
  });
  const cal = calendar({ version: "v3", auth, rootUrl: getGoogleApiRootUrl() });
  if (valid) return cal;

  // may throw `invalid_grant` error
  try {
    const tokens = await auth.refreshAccessToken();
    const newAccessToken = tokens.credentials.access_token;
    const newExpiresAt = tokens.credentials.expiry_date ?? undefined;
    const newRefreshToken = tokens.credentials.refresh_token ?? undefined;

    await saveCalendarTokens({
      emailAccountId,
      provider: "google",
      connectionId,
      previousRefreshToken: refreshToken,
      expectedExpiresAt: expiresAt,
      tokens: {
        accessToken: newAccessToken ?? undefined,
        refreshToken: newRefreshToken,
        expiresAt: newExpiresAt ? new Date(newExpiresAt) : null,
      },
      logger,
    });

    return cal;
  } catch (error) {
    if (isInvalidGrantError(error)) {
      await markCalendarAuthorizationExpired({
        emailAccountId,
        connectionId,
        provider: "google",
        accessToken,
        refreshToken,
        logger,
      });
      logger.warn("Error refreshing Calendar access token", {
        emailAccountId,
        error: error instanceof Error ? error.message : String(error),
        errorDescription: (
          error as Error & {
            response?: { data?: { error_description?: string } };
          }
        ).response?.data?.error_description,
      });
    }

    throw error;
  }
};

export async function fetchGoogleCalendars(
  calendarClient: calendar_v3.Calendar,
  logger: Logger,
) {
  try {
    const response = await calendarClient.calendarList.list();
    return response.data.items || [];
  } catch (error) {
    logger.error("Error fetching Google calendars", { error });
    throw new SafeError("Failed to fetch calendars");
  }
}
