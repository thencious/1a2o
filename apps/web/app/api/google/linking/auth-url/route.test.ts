import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockAuthState,
  mockGenerateAuthUrl,
  mockHasActiveAccountLinkingUser,
  mockFindReconnectTarget,
} = vi.hoisted(() => ({
  mockAuthState: { userId: "user-1" } as { userId: string; emailOtp?: boolean },
  mockGenerateAuthUrl: vi.fn(
    (_options: { scope: string }) =>
      "https://accounts.google.com/o/oauth2/auth",
  ),
  mockHasActiveAccountLinkingUser: vi.fn(),
  mockFindReconnectTarget: vi.fn(),
}));

vi.mock("@/env", () => ({
  env: {
    AUTH_SECRET: "test-auth-secret",
    NEXT_PUBLIC_BASE_URL: "http://localhost:3000",
  },
}));

vi.mock("@/utils/middleware", async () => {
  const { createWithAuthTestMiddleware } = await vi.importActual<
    typeof import("@/__tests__/helpers")
  >("@/__tests__/helpers");

  return createWithAuthTestMiddleware({ auth: mockAuthState });
});

vi.mock("@/utils/gmail/client", () => ({
  getLinkingOAuth2Client: vi.fn(() => ({
    generateAuthUrl: mockGenerateAuthUrl,
  })),
}));

vi.mock("@/utils/oauth/account-linking", async (importActual) => {
  const actual =
    await importActual<typeof import("@/utils/oauth/account-linking")>();
  return {
    getMailboxLinkingBlockedResponse: actual.getMailboxLinkingBlockedResponse,
    hasActiveAccountLinkingUser: mockHasActiveAccountLinkingUser,
  };
});

vi.mock("@/utils/oauth/reconnect-target", () => ({
  findReconnectTarget: mockFindReconnectTarget,
}));

import { GET } from "./route";

describe("google linking auth-url route", () => {
  const createRequest = () =>
    new NextRequest("http://localhost:3000/api/google/linking/auth-url");

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.emailOtp = undefined;
    mockHasActiveAccountLinkingUser.mockResolvedValue(true);
  });

  it("returns an auth URL for a provider session", async () => {
    const response = await GET(createRequest(), {} as never);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      url: "https://accounts.google.com/o/oauth2/auth",
    });
    const [{ scope }] = mockGenerateAuthUrl.mock.calls[0];
    expect(scope.split(" ")).toEqual(
      expect.arrayContaining([
        "https://www.googleapis.com/auth/gmail.modify",
        "https://www.googleapis.com/auth/calendar.readonly",
        "https://www.googleapis.com/auth/calendar.events",
      ]),
    );
  });

  it("does not let an email code session start mailbox linking", async () => {
    mockAuthState.emailOtp = true;

    const response = await GET(createRequest(), {} as never);

    expect(response.status).toBe(403);
    expect(mockGenerateAuthUrl).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie") ?? "").not.toContain(
      "google_linking_state=",
    );
  });

  it("allows a browser session to reconnect the specific mailbox without forcing consent", async () => {
    mockFindReconnectTarget.mockResolvedValue({
      id: "mailbox",
      email: "mail@example.com",
    });
    const response = await GET(
      new NextRequest(
        "http://localhost:3000/api/google/linking/auth-url?emailAccountId=mailbox",
      ),
      {} as never,
    );
    expect(response.status).toBe(200);
    const [options] = mockGenerateAuthUrl.mock.calls[0];
    expect(options).toMatchObject({
      login_hint: "mail@example.com",
      access_type: "offline",
    });
    expect(options).not.toHaveProperty("prompt");
  });
});
