import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/utils/__mocks__/prisma";
import { GET, POST, PATCH, DELETE } from "./route";
import { POST as display } from "@/app/api/mobile/pair/display/route";

const stubs = vi.hoisted(() => ({
  config: {
    LOCAL_AGENTS_ENABLED: "true",
    LOCAL_AGENTS_OWNER_ID: "owner",
    INTERNAL_API_KEY: "unit-test-key",
  },
  fetch: vi.fn(),
  configured: vi.fn(),
  limit: vi.fn(),
}));
vi.mock("@/utils/rate-limit", () => ({
  createRateLimitKey: () => "test",
  checkRateLimit: stubs.limit,
}));
vi.mock("@/utils/prisma");
vi.mock("@/env", () => ({ env: stubs.config }));
vi.mock("@/utils/auth", () => ({
  auth: async () => ({ user: { id: "owner" }, session: { id: "desktop" } }),
}));
vi.mock("@/utils/local-workspace", () => ({
  localWorkspaceRoot: () => "sample-workspace",
}));
vi.mock("node:fs", async (importActual) => ({
  ...(await importActual<typeof import("node:fs")>()),
  existsSync: stubs.configured,
}));
vi.mock("@/utils/middleware", async () => {
  const { createWithAuthTestMiddleware } = await vi.importActual<
    typeof import("@/__tests__/helpers")
  >("@/__tests__/helpers");
  return createWithAuthTestMiddleware({
    auth: { userId: "owner" },
    handleSafeErrors: true,
  });
});

function request(
  method: string,
  host = "localhost:3000",
  origin = "http://localhost:3000",
) {
  return new Request("http://localhost:3000/api/user/agents/phone", {
    method,
    headers: { host, origin, "Content-Type": "application/json" },
    ...(method === "DELETE" || method === "PATCH"
      ? { body: JSON.stringify({ id: "1be7d19c-8009-4875-b38f-c1438c9a2a93" }) }
      : {}),
  }) as never;
}
describe("phone control is desktop-only", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubs.config.LOCAL_AGENTS_OWNER_ID = "owner";
    stubs.configured.mockReturnValue(true);
    stubs.limit.mockResolvedValue({ limited: false });
    stubs.fetch.mockImplementation(async () =>
      Response.json({ configured: true }),
    );
    vi.stubGlobal("fetch", stubs.fetch);
    prisma.verificationToken.findFirst.mockResolvedValue(null);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it("rejects non-owners, off-device hosts, cross-site requests and paired workspace sessions", async () => {
    expect(
      (await POST(request("POST", "pc.lan", "http://pc.lan"), {} as never))
        .status,
    ).toBe(403);
    expect(
      (
        await POST(
          request("POST", "localhost:3000", "https://other.example"),
          {} as never,
        )
      ).status,
    ).toBe(403);
    stubs.config.LOCAL_AGENTS_OWNER_ID = "elsewhere";
    expect((await GET(request("GET"), {} as never)).status).toBe(403);
    stubs.config.LOCAL_AGENTS_OWNER_ID = "owner";
    prisma.verificationToken.findFirst.mockResolvedValue({
      expires: new Date(),
    } as never);
    expect((await DELETE(request("DELETE"), {} as never)).status).toBe(403);
    expect((await PATCH(request("PATCH"), {} as never)).status).toBe(403);
    expect(stubs.fetch).not.toHaveBeenCalled();
  });
  it("does not start a background agent host until provisioned", async () => {
    stubs.configured.mockReturnValue(false);
    const status = await GET(request("GET"), {} as never);
    expect(await status.json()).toEqual({ configured: false });
    expect((await POST(request("POST"), {} as never)).status).toBe(409);
    expect(stubs.fetch).not.toHaveBeenCalled();
  });
  it("uses an isolated loopback credential for QR and revoke requests", async () => {
    const res = await POST(request("POST"), {} as never);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    await PATCH(request("PATCH"), {} as never);
    await DELETE(request("DELETE"), {} as never);
    expect(stubs.fetch.mock.calls.map((c) => c[0])).toEqual([
      "http://127.0.0.1:3014/invite",
      "http://127.0.0.1:3014/devices/1be7d19c-8009-4875-b38f-c1438c9a2a93",
      "http://127.0.0.1:3014/devices/1be7d19c-8009-4875-b38f-c1438c9a2a93",
    ]);
    expect(stubs.fetch.mock.calls[0][1].headers.Authorization).not.toContain(
      "unit-test-key",
    );
  });
  it("allows only a current paired Android session to ring the PC and never returns a QR", async () => {
    const scan = (extra: Record<string, string> = {}) =>
      display(
        new Request("https://workspace.example/api/mobile/pair/display", {
          method: "POST",
          headers: { "X-1a2o-Scanner": "agents", ...extra },
        }) as never,
        {} as never,
      );
    expect((await scan()).status).toBe(403);
    prisma.verificationToken.findFirst.mockResolvedValue({
      expires: new Date(0),
    } as never);
    expect((await scan()).status).toBe(403);
    prisma.verificationToken.findFirst.mockResolvedValue({
      expires: new Date(Date.now() + 10000),
    } as never);
    expect((await scan({ Origin: "https://workspace.example" })).status).toBe(
      403,
    );
    expect((await scan({ "X-1a2o-Scanner": "wrong" })).status).toBe(403);
    stubs.limit.mockResolvedValueOnce({ limited: true });
    expect((await scan()).status).toBe(429);
    expect(stubs.fetch).not.toHaveBeenCalled();
    stubs.fetch.mockResolvedValueOnce(
      Response.json({ link: "private" }, { status: 202 }),
    );
    const result = await scan();
    expect(result.status).toBe(202);
    expect(await result.text()).toBe("");
    expect(stubs.fetch).toHaveBeenCalledWith(
      "http://127.0.0.1:3014/display",
      expect.objectContaining({ method: "POST", redirect: "error" }),
    );
    stubs.fetch.mockRejectedValueOnce(new Error("offline"));
    expect((await scan()).status).toBe(503);
  });
});
