import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { openLedger, routerDatabase } from "./ledger.mjs";
import { ownerLedger } from "./store";
import { getAiUsage } from "./server";

let root: string;
vi.mock("server-only", () => ({}));
vi.mock("@/utils/local-workspace", () => ({ localWorkspaceRoot: () => root }));

it("keeps owner history available when the gateway goes offline and keeps live limits separate from historical totals", async () => {
  root = await mkdtemp(resolve(tmpdir(), "1a2o-source-"));
  const day = "2026-11-10";
  const at = Date.parse("2026-11-10T01:01:01Z");
  const owner = "example-owner";
  const key = "test-only";
  vi.stubEnv("LOCAL_BEEPER_OWNER_ID", owner);
  vi.stubEnv("LOCAL_AGENTS_ENABLED", "false");
  vi.stubEnv("OPENROUTER_API_KEY", key);
  const limits = {
    dailyUsed: 63,
    perDay: 1000,
    perMinute: 20,
    backfillUsed: 50,
    backfillLimit: 500,
    nextResetAt: "2026-11-11T00:00:00Z",
  };
  const fetchHealth = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...limits, ignored: "sensitive" }))
    .mockRejectedValueOnce(new Error("offline"));
  vi.stubGlobal("fetch", fetchHealth);
  const ledger = ownerLedger(owner);
  try {
    await expect(getAiUsage("unauthorized", day)).rejects.toThrow("owner");
    expect(fetchHealth).not.toHaveBeenCalled();
    await mkdir(resolve(root, ".context/openrouter"), { recursive: true });
    const router = openLedger(routerDatabase(root, key));
    try {
      const first = router.start(
        { type: "openrouter", feature: "Summarise", model: "example" },
        at,
      );
      router.finish(first, "succeeded", 200, 110, { cost: 0.004, total: 120 });
    } finally {
      router.close();
    }
    const second = ledger.start(
      { type: "chatgpt", feature: "Summarise", model: "another" },
      at + 5,
    );
    ledger.finish(second, "succeeded", 200, 80, { total: 100 });
    const online = await getAiUsage(owner, day);
    expect(online.limits).toEqual(limits);
    expect(online.warnings).toHaveLength(0);
    expect(online.groups).toHaveLength(2);
    expect(online.recent.map((row) => row.type)).toEqual([
      "chatgpt",
      "openrouter",
    ]);
    expect(JSON.stringify(online)).not.toContain("sensitive");
    const offline = await getAiUsage(owner, day);
    expect(offline.limits).toBeNull();
    expect(offline.warnings.join(" ")).toContain("offline");
    expect(offline.history).toEqual(online.history);
    expect(offline.groups).toEqual(online.groups);
    expect(fetchHealth).toHaveBeenCalledTimes(2);
  } finally {
    ledger.close();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await rm(root, { force: true, recursive: true });
  }
});
