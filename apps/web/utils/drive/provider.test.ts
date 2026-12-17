import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestLogger } from "@/__tests__/helpers";
import prisma from "@/utils/__mocks__/prisma";
import { requestMicrosoftToken } from "@/utils/outlook/oauth";
import { createDriveProviderWithRefresh } from "./provider";

vi.mock("@/utils/prisma");
vi.mock("@/utils/outlook/oauth", async (original) => ({
  ...(await original<typeof import("@/utils/outlook/oauth")>()),
  requestMicrosoftToken: vi.fn(),
}));
vi.mock("@/env", async (original) => ({
  env: {
    ...(await original<typeof import("@/env")>()).env,
    MICROSOFT_CLIENT_ID: "test",
    MICROSOFT_CLIENT_SECRET: "test",
    GOOGLE_CLIENT_ID: "test",
    GOOGLE_CLIENT_SECRET: "test",
  },
}));

const logger = createTestLogger();
const google = vi.fn<typeof fetch>();
const microsoft = vi.mocked(requestMicrosoftToken);

describe.each(["microsoft", "google"])("Drive access for %s", (provider) => {
  const connection = {
    provider,
    id: "files",
    emailAccountId: "mailbox",
    updatedAt: new Date(1000),
    expiresAt: new Date(0),
    accessToken: "old",
    refreshToken: "grant",
  };

  function respond(body: unknown, status = 200) {
    const response = Response.json(body, { status });
    if (provider === "google") google.mockResolvedValueOnce(response);
    else microsoft.mockResolvedValueOnce(response);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", google);
    prisma.driveConnection.updateMany.mockResolvedValue({ count: 1 });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns a usable provider without exchanging a fresh token", async () => {
    const drive = await createDriveProviderWithRefresh(
      { ...connection, expiresAt: new Date(Date.now() + 600_000) },
      logger,
    );
    expect(drive.name).toBe(provider);
    expect(drive.getAccessToken()).toBe("old");
    expect(google).not.toHaveBeenCalled();
    expect(microsoft).not.toHaveBeenCalled();
    expect(prisma.driveConnection.updateMany).not.toHaveBeenCalled();
  });

  it("persists rotated tokens only on the observed connection revision", async () => {
    respond({
      access_token: "new",
      refresh_token: "rotated",
      expires_in: 3600,
    });
    const drive = await createDriveProviderWithRefresh(connection, logger);
    expect(drive.name).toBe(provider);
    expect(drive.getAccessToken()).toBe("new");
    expect(prisma.driveConnection.updateMany).toHaveBeenCalledWith({
      where: {
        id: "files",
        provider,
        emailAccountId: "mailbox",
        updatedAt: connection.updatedAt,
      },
      data: {
        accessToken: "new",
        refreshToken: "rotated",
        expiresAt: expect.any(Date),
        isConnected: true,
      },
    });
    expect(prisma.driveConnection.update).not.toHaveBeenCalled();
  });

  it("shares a concurrent grant exchange only for the same mailbox revision", async () => {
    respond({ access_token: "first" });
    respond({ access_token: "second" });
    const drives = await Promise.all([
      createDriveProviderWithRefresh(connection, logger),
      createDriveProviderWithRefresh({ ...connection }, logger),
      createDriveProviderWithRefresh(
        { ...connection, updatedAt: new Date(2000) },
        logger,
      ),
    ]);
    expect(drives.map((item) => item.getAccessToken())).toEqual([
      "first",
      "first",
      "second",
    ]);
    expect(prisma.driveConnection.updateMany).toHaveBeenCalledTimes(2);
  });

  it("avoids acting on another drive after a concurrent reconnect", async () => {
    respond({ access_token: "stale" });
    prisma.driveConnection.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      createDriveProviderWithRefresh(connection, logger),
    ).rejects.toThrow(/changed/);
    expect(prisma.driveConnection.update).not.toHaveBeenCalled();
  });

  it("only disconnects a rejected grant", async () => {
    respond({ error: "temporarily_unavailable" }, 503);
    await expect(
      createDriveProviderWithRefresh(connection, logger),
    ).rejects.toThrow(/try again/i);
    expect(prisma.driveConnection.update).not.toHaveBeenCalled();
    expect(prisma.driveConnection.updateMany).not.toHaveBeenCalled();
    respond({ error: "invalid_grant" }, 400);
    await expect(
      createDriveProviderWithRefresh(connection, logger),
    ).rejects.toThrow(/reconnect/i);
    expect(prisma.driveConnection.updateMany).toHaveBeenCalledWith({
      where: {
        id: "files",
        provider,
        emailAccountId: "mailbox",
        updatedAt: connection.updatedAt,
      },
      data: { isConnected: false },
    });
  });
});
