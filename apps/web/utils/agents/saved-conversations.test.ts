import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import {
  readPanelPreviews,
  readSavedConversations,
} from "./saved-conversations";

it("previews the last sent prompt and matching reply, replacing stale replies with the live status", async () => {
  const home = await mkdtemp(join(tmpdir(), "agent-previews-"));
  const db = new DatabaseSync(join(home, "thread_history_1.sqlite"));
  try {
    db.exec(`
      CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT);
      CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,item_type TEXT,item_json TEXT);
      INSERT INTO thread_turns VALUES
        ('open','old',1,'completed'),('open','latest',4,'inProgress'),
        ('media','item',1,'completed'),('unrelated','extra',1,'completed');
    `);
    const insert = db.prepare("INSERT INTO thread_items VALUES(?,?,?,?,?)");
    const text = (s: string) => ({ type: "text", text: s });
    insert.run(
      "open",
      "old",
      2,
      "userMessage",
      JSON.stringify({ content: [text("Previous prompt")] }),
    );
    insert.run(
      "open",
      "old",
      3,
      "agentMessage",
      JSON.stringify({ text: "Previous reply" }),
    );
    insert.run(
      "open",
      "latest",
      5,
      "userMessage",
      JSON.stringify({ content: [text("Initial prompt")] }),
    );
    insert.run(
      "open",
      "latest",
      6,
      "agentMessage",
      JSON.stringify({ text: "Earlier progress" }),
    );
    insert.run(
      "open",
      "latest",
      7,
      "userMessage",
      JSON.stringify({
        content: [
          { type: "image", url: "private" },
          text("One\n  more\tthing"),
        ],
      }),
    );
    insert.run(
      "open",
      "latest",
      8,
      "webSearch",
      JSON.stringify({ query: "not for the list" }),
    );
    insert.run(
      "media",
      "item",
      2,
      "userMessage",
      JSON.stringify({ content: [{ type: "image", url: "private" }] }),
    );
    insert.run(
      "media",
      "item",
      3,
      "agentMessage",
      JSON.stringify({ text: "Done\nnow" }),
    );
    new DatabaseSync(join(home, "thread_history_2.sqlite")).close();
    const visible = () =>
      readPanelPreviews(["open", "media", "open", "empty"], home);
    const working = await visible();
    expect(working.size).toBe(2);
    expect(working.get("open")).toEqual({
      prompt: "One more thing",
      response: "Searching the web…",
      working: true,
    });
    expect(working.get("media")).toEqual({
      prompt: "Image",
      response: "Done now",
      working: false,
    });
    insert.run(
      "open",
      "latest",
      9,
      "reasoning",
      JSON.stringify({ text: "non-public" }),
    );
    expect((await visible()).get("open")?.response).toBe("Working…");
    insert.run(
      "open",
      "latest",
      10,
      "agentMessage",
      JSON.stringify({ text: "Ready\n\n" + "🙂".repeat(300) }),
    );
    db.exec(
      "UPDATE thread_turns SET status='completed' WHERE turn_id='latest'",
    );
    expect((await visible()).get("open")).toEqual({
      prompt: "One more thing",
      response: "Ready " + "🙂".repeat(214) + "…",
      working: false,
    });
  } finally {
    db.close();
    await rm(home, { recursive: true, force: true });
  }
});

it("uses message and turn times for recency, including unfinished turns", async () => {
  const home = await mkdtemp(join(tmpdir(), "agent-activity-"));
  const db = new DatabaseSync(join(home, "thread_history_1.sqlite"));
  try {
    db.exec(`
      CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER);
      CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,item_type TEXT,item_json TEXT,created_at_ms INTEGER);
      INSERT INTO thread_turns VALUES ('one','turn',1,'inProgress',100,NULL);
      INSERT INTO thread_items VALUES ('one','turn',2,'userMessage','{"content":[{"type":"text","text":"Steer"}]}',121012);
    `);
    const read = async () =>
      (await readPanelPreviews(["one"], home)).get("one");
    expect((await read())?.at).toBe(121012);
    db.exec("UPDATE thread_turns SET completed_at=130,status='completed'");
    expect((await read())?.at).toBe(130000);
  } finally {
    db.close();
    await rm(home, { recursive: true, force: true });
  }
});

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
