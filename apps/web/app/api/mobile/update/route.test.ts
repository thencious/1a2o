import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/utils/__mocks__/prisma";

const fixture = vi.hoisted(() => ({ root: "" }));
vi.mock("@/utils/local-workspace", () => ({
  localWorkspaceRoot: () => fixture.root,
}));
vi.mock("@/utils/prisma");
vi.mock("@/utils/auth", () => ({
  auth: async () => ({
    user: { id: "sample-owner" },
    session: { id: "sample-session" },
  }),
}));
vi.mock("@/env", () => ({
  env: {
    LOCAL_AGENTS_OWNER_ID: "sample-owner",
    LOCAL_NEXT_BUILD_DIR: ".next-releases/123",
  },
}));
vi.mock("@/utils/middleware", async () => {
  const { createWithAuthTestMiddleware } = await vi.importActual<
    typeof import("@/__tests__/helpers")
  >("@/__tests__/helpers");
  return createWithAuthTestMiddleware({
    auth: { userId: "sample-owner" },
    handleSafeErrors: true,
  });
});

import { GET } from "./route";
const data = Buffer.from("example package");
const sha256 = createHash("sha256").update(data).digest("hex");
const info = { version: "1.2.3", code: 12, sha256, size: data.length };
function get(search = "", site = "same-origin") {
  return GET(
    new Request(`https://example.com/api/mobile/update${search}`, {
      headers: { "sec-fetch-site": site },
    }) as never,
    {} as never,
  );
}
describe("private updates for a paired phone", () => {
  let file: string;
  beforeEach(async () => {
    fixture.root = await mkdtemp(join(tmpdir(), "phone-release-"));
    const dir = join(fixture.root, ".context/artifacts");
    await mkdir(dir, { recursive: true });
    file = join(dir, "1a2o-android-personal.apk");
    prisma.verificationToken.findFirst.mockResolvedValue({
      expires: new Date(Date.now() + 60_000),
    } as never);
  });
  afterEach(async () => {
    await rm(fixture.root, { recursive: true, force: true });
  });
  it("does not serve the package to unpaired, expired or cross-site callers", async () => {
    expect((await get("", "cross-site")).status).toBe(403);
    prisma.verificationToken.findFirst.mockResolvedValueOnce(null);
    expect((await get(`?download=${sha256}`)).status).toBe(403);
    prisma.verificationToken.findFirst.mockResolvedValueOnce({
      expires: new Date(0),
    } as never);
    expect((await get()).status).toBe(403);
  });
  it("serves only the offered package and refuses replaced or partial files", async () => {
    expect((await (await get()).json()).android).toBeNull();
    await writeFile(`${file}.json`, JSON.stringify(info));
    await writeFile(file, data);
    const response = await get();
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({
      web: expect.any(String),
      android: info,
    });
    const result = await get(`?download=${sha256}`);
    expect(result.headers.get("content-disposition")).toContain(
      "1a2o-1.2.3.apk",
    );
    expect(Buffer.from(await result.arrayBuffer())).toEqual(data);
    expect((await get("?download=../unrelated")).status).toBe(409);
    await writeFile(file, Buffer.alloc(data.length));
    expect((await get(`?download=${sha256}`)).status).toBe(409);
    await writeFile(file, "partial");
    expect((await (await get()).json()).android).toBeNull();
  });
});
