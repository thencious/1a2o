import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { createTestLogger } from "@/__tests__/helpers";
import { POST } from "./route";
const mocks = vi.hoisted(() => ({ readRuns: vi.fn(), takeDraft: vi.fn() }));
vi.mock("@/env", () => ({
  env: {
    LOCAL_AGENTS_OWNER_ID: "example",
    LOCAL_AGENTS_ENABLED: "true",
    INTERNAL_API_KEY: "test",
  },
}));
vi.mock("@/utils/automation/workspace-store", () => mocks);
vi.mock("@/utils/middleware", () => ({
  withError: (_label: string, call: unknown) => call,
}));
const thread = "dab29ad7-2593-428b-83f8-31a3f33813a1";
const id = "1".repeat(64);
function post(change?: unknown, extra?: Record<string, string>) {
  return POST(
    Object.assign(
      new NextRequest("http://127.0.0.1:3000/api/user/agents/phone/drafts", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          authorization:
            "Bearer " +
            createHmac("sha256", "test")
              .update("1a2o/phone-agent-drafts/v1")
              .digest("hex"),
          "content-type": "application/json",
          ...extra,
        },
        body: JSON.stringify({ thread, change }),
      }),
      { logger: createTestLogger() },
    ),
  );
}
describe("agent rule drafts for mobile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const example = {
      id,
      name: "Planning",
      action: "agents.draft",
      status: "draft",
      draft: { target: thread, text: "Check the plan", private: "exclude" },
    };
    mocks.readRuns.mockResolvedValue([
      example,
      { ...example, action: "messages.draft", id: "2".repeat(64) },
      { ...example, draft: { target: "other" }, id: "3".repeat(64) },
      { ...example, status: "done", id: "4".repeat(64) },
    ]);
    mocks.takeDraft.mockResolvedValue({ saved: true });
  });
  it("rejects browser and untrusted requests before reading anything", async () => {
    for (const headers of [
      { origin: "http://127.0.0.1:3000" },
      { host: "other" },
      { authorization: "Bearer test" },
    ]) {
      await expect(
        post(undefined, headers as Record<string, string>),
      ).rejects.toThrow("not available");
    }
    expect(mocks.readRuns).not.toHaveBeenCalled();
  });
  it("shows and consumes only the current conversation's pending agent command", async () => {
    expect(await (await post()).json()).toEqual([
      {
        id,
        name: "Planning",
        target: thread,
        text: "Check the plan",
        domain: "agents",
        action: "agents.draft",
      },
    ]);
    await expect(
      post({ draftId: "3".repeat(64), dismiss: true }),
    ).rejects.toThrow("no longer");
    expect(mocks.takeDraft).not.toHaveBeenCalled();
    await post({ draftId: id, dismiss: false });
    expect(mocks.takeDraft).toHaveBeenCalledWith(
      "example",
      id,
      "agents.draft",
      false,
    );
  });
});
