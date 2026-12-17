import { beforeEach, describe, expect, it, vi } from "vitest";
import { auth, calendar } from "@googleapis/calendar";
import { createTestLogger } from "@/__tests__/helpers";
import prisma from "@/utils/__mocks__/prisma";
import {
  getCalendarClientWithRefresh,
  getCalendarOAuth2Client,
} from "@/utils/calendar/client";
import {
  getGoogleApiRootUrl,
  getGoogleOauthClientOptions,
} from "@/utils/gmail/oauth";

vi.mock("@/utils/prisma");

const { calendarEnv } = vi.hoisted(() => ({
  calendarEnv: {
    NEXT_PUBLIC_BASE_URL: "http://localhost:3000",
    GOOGLE_CALENDAR_REDIRECT_URI: undefined as string | undefined,
  },
}));
vi.mock("@/env", () => ({ env: calendarEnv }));

vi.mock("@/utils/gmail/oauth", () => ({
  getGoogleApiRootUrl: vi.fn(() => "http://localhost:4444"),
  getGoogleOauthClientOptions: vi.fn((redirectUri?: string) => ({
    clientId: "client-id",
    clientSecret: "client-secret",
    redirectUri,
    endpoints: {
      oauth2TokenUrl: "http://localhost:4444/oauth2/token",
    },
  })),
}));

const setCredentials = vi.fn();
const refreshAccessToken = vi.fn();
const logger = createTestLogger();

vi.mock("@googleapis/calendar", () => ({
  auth: {
    OAuth2: vi.fn(function OAuth2() {
      return {
        setCredentials,
        refreshAccessToken,
      };
    }),
  },
  calendar: vi.fn(),
}));

describe("google calendar client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calendarEnv.GOOGLE_CALENDAR_REDIRECT_URI = undefined;
    prisma.calendarConnection.updateMany.mockResolvedValue({ count: 1 } as any);
  });
  it("uses the same configured registered redirect for Calendar authorization and token exchange", async () => {
    calendarEnv.GOOGLE_CALENDAR_REDIRECT_URI =
      "http://localhost:3000/api/google/linking/callback";
    await getCalendarOAuth2Client();
    expect(getGoogleOauthClientOptions).toHaveBeenLastCalledWith(
      calendarEnv.GOOGLE_CALENDAR_REDIRECT_URI,
    );
  });
  it("retains the normal Calendar callback when no override is configured", async () => {
    await getCalendarOAuth2Client();
    expect(getGoogleOauthClientOptions).toHaveBeenLastCalledWith(
      "http://localhost:3000/api/google/calendar/callback",
    );
  });

  it("saves refreshed tokens to the requested calendar connection", async () => {
    const expectedExpiresAt = Date.now() - 1000;
    const refreshedExpiresAt = Date.now() + 3_600_000;
    refreshAccessToken.mockResolvedValue({
      credentials: {
        access_token: "new-access-token",
        expiry_date: refreshedExpiresAt,
      },
    });
    await getCalendarClientWithRefresh({
      accessToken: "stale-access-token",
      refreshToken: "target-refresh-token",
      expiresAt: expectedExpiresAt,
      emailAccountId: "email-account-id",
      connectionId: "target-google-connection-id",
      logger,
    });

    expect(prisma.calendarConnection.updateMany).toHaveBeenCalledWith({
      where: {
        id: "target-google-connection-id",
        emailAccountId: "email-account-id",
        provider: "google",
        expiresAt: {
          gte: new Date(expectedExpiresAt),
          lt: new Date(expectedExpiresAt + 1),
        },
      },
      data: {
        accessToken: "new-access-token",
        refreshToken: undefined,
        expiresAt: new Date(refreshedExpiresAt),
      },
    });
    expect(prisma.calendarConnection.update).not.toHaveBeenCalled();
    expect(prisma.calendarConnection.findMany).not.toHaveBeenCalled();
  });

  it("matches the calendar connection by refresh token when no connection id is provided", async () => {
    const refreshedExpiresAt = Date.now() + 3_600_000;
    refreshAccessToken.mockResolvedValue({
      credentials: {
        access_token: "new-access-token",
        expiry_date: refreshedExpiresAt,
      },
    });
    const updatedAt = new Date();
    prisma.calendarConnection.findMany.mockResolvedValue([
      { id: "unrelated", refreshToken: "other", updatedAt },
      {
        id: "target-google-connection-id",
        refreshToken: "target-refresh-token",
        updatedAt,
      },
    ]);

    await getCalendarClientWithRefresh({
      accessToken: "stale-access-token",
      refreshToken: "target-refresh-token",
      expiresAt: Date.now() - 1000,
      emailAccountId: "email-account-id",
      logger,
    });

    expect(prisma.calendarConnection.findMany).toHaveBeenCalledWith({
      where: { emailAccountId: "email-account-id", provider: "google" },
      select: { id: true, refreshToken: true, updatedAt: true },
    });
    expect(prisma.calendarConnection.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "target-google-connection-id",
          updatedAt,
        }),
      }),
    );
  });

  it("skips stale Google calendar token saves when another refresh already won", async () => {
    prisma.calendarConnection.updateMany.mockResolvedValue({ count: 0 } as any);
    refreshAccessToken.mockResolvedValue({
      credentials: {
        access_token: "new-access-token",
        expiry_date: Date.now() + 3_600_000,
      },
    });

    await getCalendarClientWithRefresh({
      accessToken: "stale-access-token",
      refreshToken: "target-refresh-token",
      expiresAt: Date.now() - 1000,
      emailAccountId: "email-account-id",
      connectionId: "target-google-connection-id",
      logger,
    });

    expect(prisma.calendarConnection.update).not.toHaveBeenCalled();
    expect(prisma.calendarConnection.updateMany).toHaveBeenCalledOnce();
  });

  it("uses emulator-aware OAuth and Calendar API options", async () => {
    await getCalendarClientWithRefresh({
      accessToken: "access-token",
      refreshToken: "refresh-token",
      expiresAt: Date.now() + 3_600_000,
      emailAccountId: "email-account-id",
      logger,
    });

    expect(getGoogleOauthClientOptions).toHaveBeenCalledWith();
    expect(auth.OAuth2).toHaveBeenCalledWith({
      clientId: "client-id",
      clientSecret: "client-secret",
      redirectUri: undefined,
      endpoints: {
        oauth2TokenUrl: "http://localhost:4444/oauth2/token",
      },
    });
    expect(getGoogleApiRootUrl).toHaveBeenCalledWith();
    expect(calendar).toHaveBeenCalledWith({
      version: "v3",
      auth: expect.any(Object),
      rootUrl: "http://localhost:4444",
    });
  });
});
