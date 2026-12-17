import { mkdtemp, mkdir, writeFile, appendFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { it, expect, vi } from "vitest";
import { openLedger } from "./ledger.mjs";
import { indexPanels } from "./panels";
import { readSource } from "./report";

vi.mock("server-only", () => ({}));

it("imports only unique token increments from linked conversations, preserving the cursor across restarts", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "1a2o-panel-"));
  const sessions = resolve(root, "sessions");
  const folder = resolve(sessions, "2026/12/15");
  const dir = resolve(root, ".context/agents");
  const file = (id: string) =>
    resolve(folder, `rollout-test-${id.repeat(36)}.jsonl`);
  const day = "2026-12-15";
  const timestamp = `${day}T05:10:02.000Z`;
  const reset = Math.floor(Date.now() / 1000) + 1000;
  const event = (total: number) =>
    JSON.stringify({
      timestamp,
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          total_token_usage: { total_tokens: total },
          last_token_usage: {
            input_tokens: 90,
            output_tokens: 10,
            total_tokens: 100,
            cached_input_tokens: 30,
            reasoning_output_tokens: 6,
          },
        },
        rate_limits: {
          limit_id: "codex",
          primary: { used_percent: 40, window_minutes: 300, resets_at: reset },
          secondary: { used_percent: 30, window_minutes: 10_080, resets_at: 1 },
        },
      },
    });
  const path = resolve(root, "owner.sqlite");
  let ledger = openLedger(path);
  try {
    await mkdir(folder, { recursive: true });
    await mkdir(dir, { recursive: true });
    await writeFile(
      resolve(dir, "panels.json"),
      JSON.stringify([
        { chat_id: "a".repeat(36) },
        {
          chat_id: "b".repeat(36),
          cwd: resolve(root, ".context/agent-actions"),
        },
        { chat_id: "a".repeat(36) },
      ]),
    );
    const model = JSON.stringify({
      timestamp,
      type: "turn_context",
      payload: { model: "example-1", instructions: "private instructions" },
    });
    const privateMessage = JSON.stringify({
      timestamp,
      type: "event_msg",
      payload: {
        type: "agent_message",
        message: `private text${"c".repeat(600_000)}`,
      },
    });
    await writeFile(
      file("a"),
      [model, event(100), event(100), privateMessage, event(200)].join("\n"),
    );
    await writeFile(file("b"), `${event(100)}\n`);
    await writeFile(file("c"), `${event(100)}\n`);
    const initial = await indexPanels(root, ledger, sessions);
    expect(initial?.windows).toEqual([
      { minutes: 300, used: 40, resetsAt: reset * 1000 },
    ]);
    const rows = () => readSource(ledger.db, day).attempts;
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      model: "example-1",
      type: "agents",
      feature: "Agent conversations",
      tokens: 100,
      cached: 30,
      reasoning: 6,
      cost: null,
    });
    ledger.close();
    ledger = openLedger(path);
    await appendFile(file("a"), `\n${event(200)}\n`);
    await indexPanels(root, ledger, sessions);
    await indexPanels(root, ledger, sessions);
    expect(rows()).toHaveLength(2);
    await writeFile(
      file("a"),
      [model, event(100), event(200), event(300), ""].join("\n"),
    );
    await indexPanels(root, ledger, sessions);
    expect(rows()).toHaveLength(3);
    expect(
      JSON.stringify(ledger.db.prepare("select * from panel_cursors").all()),
    ).not.toContain("private");
    expect(
      JSON.stringify(ledger.db.prepare("select * from usage_events").all()),
    ).not.toContain("private");
  } finally {
    ledger.close();
    await rm(root, { force: true, recursive: true });
  }
});
