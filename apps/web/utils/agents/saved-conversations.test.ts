import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { readSavedConversations } from "./saved-conversations";

it("reads only catalog entries, preferring the newest usable Codex database", async () => {
  const home = await mkdtemp(join(tmpdir(), "agent-model-"));
  try {
    expect((await readSavedConversations(["saved"], home)).size).toBe(0);
    for (const version of [5, 10, 11]) {
      const db = new DatabaseSync(join(home, `state_${version}.sqlite`));
      try {
        if (version === 11) continue;
        db.exec(
          "CREATE TABLE threads(id TEXT PRIMARY KEY,model TEXT,reasoning_effort TEXT)",
        );
        const put = db.prepare("INSERT INTO threads VALUES(?,?,?)");
        put.run("saved", "gpt", version === 10 ? "high" : "low");
        put.run("private", "other", "medium");
        if (version === 5) put.run("older", "previous", "medium");
      } finally {
        db.close();
      }
    }
    expect(await readSavedConversations(["saved", "older"], home)).toEqual(
      new Map([
        ["saved", { model: "gpt", effort: "high" }],
        ["older", { model: "previous", effort: "medium" }],
      ]),
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

it("uses the latest recorded end even if another turn is running or a newer database is unreadable", async () => {
  const home = await mkdtemp(join(tmpdir(), "agent-history-"));
  try {
    const db = new DatabaseSync(join(home, "thread_history_1.sqlite"));
    try {
      db.exec(`
        CREATE TABLE thread_turns(thread_id TEXT, status TEXT, completed_at INTEGER);
        INSERT INTO thread_turns VALUES
          ('active','completed',30), ('active','completed',10),
          ('active','inProgress',NULL), ('first','inProgress',NULL),
          ('stopped','interrupted',20), ('private','completed',50);
      `);
    } finally {
      db.close();
    }
    new DatabaseSync(join(home, "thread_history_2.sqlite")).close();
    const saved = await readSavedConversations(
      ["active", "stopped", "first"],
      home,
    );
    expect(saved).toEqual(
      new Map([
        ["active", { lastEndedAt: 30 }],
        ["stopped", { lastEndedAt: 20 }],
      ]),
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
