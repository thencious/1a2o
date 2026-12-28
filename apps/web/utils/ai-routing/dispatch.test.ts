import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { actionGroups } from "./catalog";
import { readAgentProbe } from "@/utils/agents/probe";
import { textActionRoute } from "./text-route";
import { actionCompletion, actionModel } from "./dispatch";
import { readActionRoute } from "./store";
import { agentCompletion } from "./agent";
import { readChatGPTAccount } from "@/utils/chatgpt/store";
import { chatGPTModel, chatGPTStatus } from "@/utils/chatgpt/service";
vi.mock("server-only", () => ({}));
vi.mock("@/utils/chatgpt/store", () => ({ readChatGPTAccount: vi.fn() }));
vi.mock("@/utils/agents/probe", () => ({ readAgentProbe: vi.fn() }));
vi.mock("./store", () => ({ readActionRoute: vi.fn() }));
vi.mock("./agent", () => ({ agentCompletion: vi.fn() }));
vi.mock("@/utils/chatgpt/service", () => ({
  chatGPTModel: vi.fn(),
  chatGPTStatus: vi.fn(),
}));
const env = vi.hoisted(() => ({
  OPENROUTER_API_KEY: "router-test",
  INTERNAL_API_KEY: "internal-test",
  OPENROUTER_BASE_URL: "http://127.0.0.1:3010/api/v1",
}));
vi.mock("@/env", () => ({ env }));
const send = vi.fn();
const url = "http://127.0.0.1:3010/api/v1/chat/completions";
const init = {
  method: "POST",
  headers: { "x-inbox-zero-feature": "Messages /draft reply" },
  body: JSON.stringify({
    models: ["original:free"],
    provider: { max_price: { prompt: 0 } },
    messages: [{ role: "user", content: "fixture" }],
  }),
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readAgentProbe).mockResolvedValue(null);
  vi.stubEnv("LOCAL_AGENTS_ENABLED", "true");
  vi.stubEnv("LOCAL_AGENTS_OWNER_ID", "u");
  vi.stubGlobal("fetch", send);
  send.mockResolvedValue(Response.json({ ok: true }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("runs an unconfigured local action through OpenRouter Free", async () => {
  await actionCompletion("u", url, init);
  expect(readActionRoute).toHaveBeenCalledWith("u", "Messages /draft reply");
  expect(send.mock.calls[0][0]).toBe(url);
  expect(JSON.parse(send.mock.calls[0][1].body).model).toBe("openrouter/free");
});
it("keeps the explicit direct-output request for JSON workflows on OpenRouter Free", async () => {
  vi.mocked(readActionRoute).mockResolvedValue({ provider: "free" });
  await actionCompletion("u", url, {
    ...init,
    body: JSON.stringify({
      ...JSON.parse(init.body),
      reasoning: { enabled: false },
      response_format: { type: "json_object" },
    }),
  });
  expect(JSON.parse(send.mock.calls[0][1].body)).toMatchObject({
    model: "openrouter/free",
    reasoning: { enabled: false },
    response_format: { type: "json_object" },
  });
});
it("selects the requested model as the sole model through the quota gateway", async () => {
  vi.mocked(readActionRoute).mockResolvedValue({
    provider: "openrouter",
    model: "test/paid",
  });
  await actionCompletion("u", url, init);
  const [target, request] = send.mock.calls[0];
  expect(target).toBe(url);
  expect(request.headers.get("x-1a2o-model-signature")).toMatch(
    /^[a-f0-9]{64}$/,
  );
  expect(JSON.parse(request.body)).toEqual({
    model: "test/paid",
    messages: [{ role: "user", content: "fixture" }],
  });
});
it("dispatches an agent request with the originating user and context", async () => {
  vi.mocked(readActionRoute).mockResolvedValue({ provider: "agents" });
  vi.mocked(agentCompletion).mockResolvedValue(Response.json({ test: true }));
  await actionCompletion("u", url, init);
  expect(agentCompletion).toHaveBeenCalledWith(
    "u",
    "Messages /draft reply",
    JSON.parse(init.body),
    undefined,
    null,
    "agents",
  );
  expect(send).not.toHaveBeenCalled();
});
it("propagates a disconnected ChatGPT model without falling back to OpenRouter", async () => {
  vi.mocked(readActionRoute).mockResolvedValue({
    provider: "chatgpt",
    model: "fixture-model",
  });
  vi.mocked(chatGPTModel).mockRejectedValue(new Error("Reconnect"));
  await expect(actionModel("u", "assistant-chat")).rejects.toThrow("Reconnect");
  expect(chatGPTModel).toHaveBeenCalledWith("u", "fixture-model", {
    feature: "assistant-chat",
  });
  expect(send).not.toHaveBeenCalled();
});

it("keeps the Chat selection independent from background tagging and honors a saved override", async () => {
  vi.mocked(readChatGPTAccount).mockResolvedValue({
    hostId: "fixture",
    enabled: true,
    scopes: [],
    model: "chat-choice",
  });
  await actionModel("u", "assistant-chat");
  expect(chatGPTModel).toHaveBeenCalledWith("u", "chat-choice", {
    feature: "assistant-chat",
  });
  expect((await actionModel("u", "Choose rule"))?.modelName).toBe(
    "openrouter/free",
  );
  vi.mocked(readActionRoute).mockResolvedValue({ provider: "free" });
  expect((await actionModel("u", "assistant-chat"))?.modelName).toBe(
    "openrouter/free",
  );
});

it("uses a single mail matching route for ordinary and reply labels", async () => {
  const routes = actionGroups["Mail and automation"];
  expect(Object.keys(routes)).not.toContain("Determine thread status");
  expect(Object.keys(routes)).toContain("Choose rule");
  await actionCompletion("u", url, {
    ...init,
    headers: { "x-inbox-zero-feature": "Choose rule" },
  });
  expect(readActionRoute).toHaveBeenCalledExactlyOnceWith("u", "Choose rule");
});

const connected = {
  hostId: "test",
  scopes: ["chatgpt.tokens.use.direct"],
  enabled: true,
  accessToken: "fixture",
  model: "chat-choice",
  expiresAt: Date.now() + 3_600_000,
};
it("builds an automation with connected Codex without forwarding the request to the gateway", async () => {
  vi.mocked(readAgentProbe).mockResolvedValue({ model: "codex-selected" });
  vi.mocked(readChatGPTAccount).mockResolvedValue(connected);
  vi.mocked(agentCompletion).mockResolvedValue(Response.json({ draft: true }));
  const response = await actionCompletion("u", url, {
    ...init,
    headers: {
      "x-inbox-zero-feature": "Prompt to rules",
      "x-inbox-zero-items": "1",
    },
  });
  expect(await response.json()).toEqual({ draft: true });
  expect(agentCompletion).toHaveBeenCalledExactlyOnceWith(
    "u",
    "Prompt to rules",
    JSON.parse(init.body),
    undefined,
    1,
    "codex",
  );
  expect(readChatGPTAccount).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
it.each([
  "AI slash command",
  "Messages /invite meeting extraction",
  "Todo deadline and work estimate",
  "Note to task summary and deadline",
  "Prompt to split",
  "Meeting Briefing",
  "email-report-executive-summary",
])("prefers connected Codex for %s", async (action) => {
  vi.mocked(readAgentProbe).mockResolvedValue({ model: "codex-selected" });
  expect((await actionModel("u", action))?.provider).toBe("codex");
});
it("uses enabled ChatGPT when Codex is unavailable and keeps the local free route when both are offline", async () => {
  vi.mocked(readAgentProbe).mockRejectedValue(new Error("offline"));
  vi.mocked(readChatGPTAccount)
    .mockResolvedValueOnce(connected)
    .mockResolvedValueOnce({ ...connected, enabled: false })
    .mockResolvedValueOnce({ ...connected, expiresAt: 1 });
  expect(await textActionRoute("u", "Prompt to rules")).toEqual({
    provider: "chatgpt",
    model: "chat-choice",
  });
  for (let i = 0; i < 3; i++)
    expect(await textActionRoute("u", "Prompt to rules")).toEqual({
      provider: "free",
    });
});
it.each([
  "Messages classification",
  "Calendars classification",
  "Bulk inbox tags (up to 10)",
  "Choose rule",
  "Cold email check",
  "Compose auto complete",
  "Workspace rule prompt",
  "email-report-summary-generation",
])("skips connection probes for regular %s", async (action) => {
  vi.mocked(readAgentProbe).mockResolvedValue({ model: "codex-selected" });
  vi.mocked(readChatGPTAccount).mockResolvedValue(connected);
  expect(await textActionRoute("u", action)).toEqual({ provider: "free" });
  expect(readAgentProbe).not.toHaveBeenCalled();
  expect(readChatGPTAccount).not.toHaveBeenCalled();
});
it("never borrows the local Codex connection for other users or disabled installations", async () => {
  vi.mocked(readAgentProbe).mockResolvedValue({ model: "codex-selected" });
  expect(await textActionRoute("other", "Prompt to rules")).toEqual({
    provider: "free",
  });
  vi.stubEnv("LOCAL_AGENTS_ENABLED", "false");
  expect(await textActionRoute("u", "Prompt to rules")).toEqual({
    provider: "free",
  });
  expect(readAgentProbe).not.toHaveBeenCalled();
});
it("preserves all user choices even when better models are connected", async () => {
  vi.mocked(readAgentProbe).mockResolvedValue({ model: "codex-selected" });
  vi.mocked(readChatGPTAccount).mockResolvedValue(connected);
  for (const choice of [
    { provider: "free" },
    { provider: "openrouter", model: "picked" },
    { provider: "agents" },
    { provider: "chatgpt", model: "picked" },
  ] as const) {
    vi.mocked(readActionRoute).mockResolvedValueOnce(choice);
    expect(await textActionRoute("u", "Prompt to rules")).toEqual(choice);
  }
  expect(readAgentProbe).not.toHaveBeenCalled();
  expect(readChatGPTAccount).not.toHaveBeenCalled();
});
it("never resubmits an in-flight Codex failure to a different provider", async () => {
  vi.mocked(readAgentProbe).mockResolvedValue({ model: "codex-selected" });
  vi.mocked(agentCompletion).mockRejectedValue(new Error("interrupted"));
  await expect(actionCompletion("u", url, init)).rejects.toThrow("interrupted");
  expect(send).not.toHaveBeenCalled();
  expect(chatGPTModel).not.toHaveBeenCalled();
});

it("discovers the first available model immediately after ChatGPT login", async () => {
  vi.mocked(readChatGPTAccount).mockResolvedValue({
    ...connected,
    model: undefined,
  });
  vi.mocked(chatGPTStatus).mockResolvedValue({
    connected: true,
    enabled: true,
    model: "first",
    email: null,
    reasoningEffort: null,
    models: [],
    error: null,
    pendingUntil: null,
    loginError: null,
  });
  expect(await textActionRoute("u", "Prompt to rules")).toEqual({
    provider: "chatgpt",
    model: "first",
  });
});
it("does not replace a disabled or unentitled account with a paid service on hosted installs", async () => {
  vi.mocked(readChatGPTAccount).mockResolvedValue({ ...connected, scopes: [] });
  const previous = env.OPENROUTER_BASE_URL;
  try {
    env.OPENROUTER_BASE_URL = "https://router.example.org/v1";
    expect(await textActionRoute("u", "Prompt to rules")).toBeUndefined();
  } finally {
    env.OPENROUTER_BASE_URL = previous;
  }
});
