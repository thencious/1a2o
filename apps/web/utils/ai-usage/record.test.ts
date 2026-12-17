import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLedger, type Ledger } from "./ledger.mjs";
import { usageFetch, trackOperation, submittedItems } from "./record";

let ledger: Ledger;
vi.mock("server-only", () => ({}));
vi.mock("./store", () => ({
  ownerLedger: () => ledger,
  isUsageOwner: (id: string) => id === "owner",
}));
const config = {
  type: "chatgpt",
  model: "selected",
  feature: "assistant-chat",
} as const;
const entries = () =>
  ledger.db.prepare("SELECT * FROM usage_events ORDER BY id").all();
beforeEach(() => {
  ledger = openLedger(":memory:");
});
afterEach(() => {
  ledger.close();
  vi.unstubAllGlobals();
});
describe("AI request history", () => {
  it("records each outbound attempt once, separates network errors and preserves the response", async () => {
    const network = vi
      .fn()
      .mockRejectedValueOnce(new Error("sensitive error message"))
      .mockResolvedValueOnce(
        Response.json({ message: "private content" }, { status: 429 }),
      )
      .mockResolvedValueOnce(
        Response.json({
          model: "result",
          usage: { input_tokens: 11, output_tokens: 4 },
          text: "private reply",
        }),
      );
    vi.stubGlobal("fetch", network);
    const request = usageFetch("owner", config);
    const url = "https://example.invalid/private-url";
    await expect(request(url)).rejects.toThrow("sensitive error message");
    expect((await request(url)).status).toBe(429);
    expect(
      await (await request(url, { body: "private input" })).json(),
    ).toMatchObject({ text: "private reply" });
    expect(entries()).toMatchObject([
      { ai_type: "chatgpt", outcome: "failed", status: null },
      { ai_type: "chatgpt", outcome: "failed", status: 429 },
      {
        ai_type: "chatgpt",
        outcome: "succeeded",
        status: 200,
        resolved_model: "result",
        total_tokens: 15,
        cost: null,
      },
    ]);
    expect(JSON.stringify(entries())).not.toMatch(/private|sensitive/);
  });
  it("does not record an unlinked user or infer charges for an unmetered voice request", async () => {
    const returned = Response.json({ private: true });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(returned));
    expect(await usageFetch("visitor", config)("https://example.invalid")).toBe(
      returned,
    );
    expect(await trackOperation("visitor", config, async () => true)).toBe(
      true,
    );
    expect(entries()).toHaveLength(0);
    await trackOperation(
      "owner",
      { type: "openai-audio", model: "voice", feature: "Live voice" },
      async () => "private",
    );
    await expect(
      trackOperation(
        "owner",
        { type: "agents", model: "Codex", feature: "Choose rule" },
        async (counters) => {
          counters.total = 7;
          throw Object.assign(new Error("private failure"), { status: 503 });
        },
      ),
    ).rejects.toThrow("private failure");
    expect(entries()).toMatchObject([
      { outcome: "succeeded", status: 200, total_tokens: null, cost: null },
      { outcome: "failed", status: 503, total_tokens: 7, cost: null },
    ]);
  });
  it("accepts only positive batch counts from the workspace", () => {
    expect(submittedItems({ "X-Inbox-Zero-Items": "10" })).toBe(10);
    expect(submittedItems({ "X-Inbox-Zero-Items": "2.5" })).toBeNull();
    expect(submittedItems()).toBeNull();
  });
});
