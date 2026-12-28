import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openLedger, type Ledger } from "@/utils/ai-usage/ledger.mjs";
import { combineSources, readSource } from "@/utils/ai-usage/report";
import { agentCompletion } from "./agent";

const mocks = vi.hoisted(() => ({ panel: vi.fn(), spawn: vi.fn() }));
let ledger: Ledger;
vi.mock("@/utils/ai-usage/store", () => ({
  ownerLedger: () => ledger,
  isUsageOwner: (user: string) => user === "owner",
}));
vi.mock("@/utils/agents/service", () => ({ localAgentsRequest: mocks.panel }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));
vi.mock("node:fs/promises", () => ({ mkdir: async () => undefined }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("LOCAL_AGENTS_ENABLED", "true");
  vi.stubEnv("LOCAL_AGENTS_OWNER_ID", "owner");
  ledger = openLedger(":memory:");
  mocks.panel.mockResolvedValue({ id: "example" });
});
afterEach(() => {
  ledger.close();
  vi.unstubAllEnvs();
});
it("tracks background Codex and visible Agents separately, including actual model and tokens", async () => {
  const requests: { ephemeral: boolean }[] = [];
  mocks.spawn.mockImplementation(() => mockBridge(requests));
  const input = { messages: [{ role: "user", content: "private text" }] };
  const response = await agentCompletion(
    "owner",
    "Prompt to rules",
    input,
    undefined,
    1,
    "codex",
  );
  expect((await response.json()).choices[0].message.content).toBe("example");
  expect(mocks.panel).not.toHaveBeenCalled();
  await agentCompletion(
    "owner",
    "Prompt to rules",
    input,
    undefined,
    1,
    "agents",
  );
  expect(mocks.panel.mock.calls.map((call) => call[2].op)).toEqual([
    "add",
    "configure",
  ]);
  expect(requests.map((r) => r.ephemeral)).toEqual([true, false]);
  const results = combineSources([
    readSource(ledger.db, new Date().toISOString().slice(0, 10)),
  ]);
  expect(results.groups).toHaveLength(2);
  for (const type of ["agents", "codex"]) {
    expect(results.groups.find((row) => row.type === type)).toMatchObject({
      feature: "Prompt to rules",
      calls: 1,
      failed: 0,
      model: "fixture-model",
      tokens: 23,
    });
  }
  expect(JSON.stringify(results)).not.toContain("private text");
});
it("checks ownership again at execution, even if the route was explicitly saved", async () => {
  await expect(
    agentCompletion(
      "another",
      "Prompt to rules",
      { messages: [] },
      undefined,
      null,
      "codex",
    ),
  ).rejects.toThrow();
  expect(mocks.spawn).not.toHaveBeenCalled();
  expect(mocks.panel).not.toHaveBeenCalled();
});
function mockBridge(requests: { ephemeral: boolean }[]) {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    exitCode: 0,
  });
  child.stdin.on("data", (data) => requests.push(JSON.parse(data.toString())));
  child.stdin.on("finish", () => {
    const rows = [
      {
        type: "thread.started",
        thread_id: "00000000-0000-0000-0000-000000000001",
        model: "fixture-model",
      },
      { type: "usage", total: 23 },
      {
        type: "item.completed",
        item: {
          type: "agent_message",
          text: JSON.stringify({ content: "example", tool_calls: [] }),
        },
      },
    ];
    child.stdout.end(`${rows.map((row) => JSON.stringify(row)).join("\n")}\n`);
    child.emit("close", 0);
  });
  return child;
}
