import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { readAgentProbe } from "@/utils/agents/probe";
import { readActionRoute, saveActionRoutes } from "@/utils/ai-routing/store";
import { actionGroups, type ActionRoute } from "@/utils/ai-routing/catalog";
import { readChatGPTAccount } from "@/utils/chatgpt/store";

vi.mock("@/utils/middleware", async () => {
  const { createWithAuthTestMiddleware } = await vi.importActual<
    typeof import("@/__tests__/helpers")
  >("@/__tests__/helpers");
  return createWithAuthTestMiddleware({ auth: { userId: "owner" } });
});
vi.mock("@/utils/prisma", () => ({
  default: { user: { findUnique: async () => null } },
}));
vi.mock("@/utils/chatgpt/service", () => ({ chatGPTStatus: vi.fn() }));
vi.mock("@/utils/chatgpt/store", () => ({ readChatGPTAccount: vi.fn() }));
vi.mock("@/utils/agents/probe", () => ({ readAgentProbe: vi.fn() }));
vi.mock("@/utils/ai-routing/store", () => ({
  readActionRoute: vi.fn(),
  saveActionRoutes: vi.fn(),
}));
vi.mock("@/utils/voice/runtime", () => ({
  voiceActionRoute: async () => ({ provider: "off" }),
}));
vi.mock("@/env", () => ({
  env: { OPENROUTER_BASE_URL: "http://127.0.0.1:3010/api/v1" },
}));
const url = "http://localhost:3000/api/user/ai-actions";
const choices = new Map<string, ActionRoute>();
const build = "Prompt to rules";
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("LOCAL_AGENTS_ENABLED", "true");
  vi.stubEnv("LOCAL_AGENTS_OWNER_ID", "owner");
  choices.clear();
  vi.mocked(readAgentProbe).mockResolvedValue({ model: "example" });
  vi.mocked(readActionRoute).mockImplementation(async (_user, key) =>
    choices.get(key),
  );
  vi.mocked(saveActionRoutes).mockImplementation(async (_user, rows) => {
    for (const [key, route] of Object.entries(rows)) {
      if (route) choices.set(key, route);
      else choices.delete(key);
    }
  });
});
afterEach(() => vi.unstubAllEnvs());
it("shares one connection check across the entire list without persisting recommendations", async () => {
  const data = await load();
  expect(data.codex).toEqual({ model: "example" });
  expect(readAgentProbe).toHaveBeenCalledTimes(1);
  expect(readChatGPTAccount).toHaveBeenCalledTimes(1);
  expect(data.routes[build]).toEqual({ provider: "codex" });
  expect(data.routes["Messages classification"]).toEqual({ provider: "free" });
  expect(data.routes["Voice dictation"]).toEqual({ provider: "off" });
  expect(data.overrides).toEqual([]);
  expect(saveActionRoutes).not.toHaveBeenCalled();
});
it("updates a whole section, restores one row then tracks disconnect and reconnect", async () => {
  const section = "Mail and automation";
  expect((await save({ section, route: { provider: "free" } })).ok).toBe(true);
  const pinned = await load();
  expect(pinned.routes[build]).toEqual({ provider: "free" });
  expect(pinned.overrides.sort()).toEqual(
    Object.keys(actionGroups[section]).sort(),
  );
  expect((await save({ action: build, route: null })).ok).toBe(true);
  expect((await load()).routes[build]).toEqual({ provider: "codex" });
  vi.mocked(readAgentProbe).mockResolvedValue(null);
  expect((await load()).routes[build]).toEqual({ provider: "free" });
  vi.mocked(readAgentProbe).mockResolvedValue({ model: "other" });
  const online = await load();
  expect(online.routes[build]).toEqual({ provider: "codex" });
  expect(online.routes["Prompt to split"]).toEqual({ provider: "free" });
  expect(online.codex.model).toBe("other");
  expect((await save({ section, route: null })).ok).toBe(true);
  expect((await load()).overrides).toHaveLength(0);
});
it("supports pinning Codex but rejects missing accounts, unauthorized users and voice actions", async () => {
  const route = { provider: "codex" };
  expect((await save({ action: build, route })).ok).toBe(true);
  vi.mocked(readAgentProbe).mockResolvedValue(null);
  expect((await load()).routes[build]).toEqual(route);
  expect((await save({ action: build, route })).status).toBe(400);
  vi.mocked(readAgentProbe).mockResolvedValue({ model: "other" });
  vi.stubEnv("LOCAL_AGENTS_OWNER_ID", "another");
  expect((await save({ action: build, route })).status).toBe(400);
  expect((await save({ section: "Voice", route: null })).status).toBe(400);
  expect((await save({ section: "Voice", route })).status).toBe(400);
  expect(saveActionRoutes).toHaveBeenCalledTimes(1);
});
async function load() {
  return (await GET(new Request(url) as never, {} as never)).json();
}
function save(body: unknown) {
  return POST(
    new Request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
    {} as never,
  );
}
