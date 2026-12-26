import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { actionGroups } from "./catalog";
import { actionCompletion, actionModel } from "./dispatch";
import { readActionRoute } from "./store";
import { agentCompletion } from "./agent";
import { readChatGPTAccount } from "@/utils/chatgpt/store";
import { chatGPTModel } from "@/utils/chatgpt/service";
vi.mock("server-only", () => ({}));
vi.mock("@/utils/chatgpt/store", () => ({ readChatGPTAccount: vi.fn() }));
vi.mock("./store", () => ({ readActionRoute: vi.fn() }));
vi.mock("./agent", () => ({ agentCompletion: vi.fn() }));
vi.mock("@/utils/chatgpt/service", () => ({ chatGPTModel: vi.fn() }));
vi.mock("@/env", () => ({
  env: {
    OPENROUTER_API_KEY: "router-test",
    INTERNAL_API_KEY: "internal-test",
    OPENROUTER_BASE_URL: "http://127.0.0.1:3010/api/v1",
  },
}));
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
  vi.stubGlobal("fetch", send);
  send.mockResolvedValue(Response.json({ ok: true }));
});
afterEach(() => vi.unstubAllGlobals());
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

it("preserves the connected Chat model for Chat only and honors a saved override", async () => {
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
  expect((await actionModel("u", "AI slash command"))?.modelName).toBe(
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
