import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function routerDatabase(root, apiKey) {
  const id = createHash("sha256").update(apiKey).digest("hex").slice(0, 16);
  return resolve(root, ".context/openrouter", `${id}.sqlite`);
}
export function routerType(model, explicit = false) {
  return !explicit && (model === "openrouter/free" || model.endsWith(":free"))
    ? "free"
    : "openrouter";
}

// The gateway's historical schema stays intact, including its quota tables.
// Other providers use the same counters in a separate owner-scoped file.
export function openLedger(path) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=1500;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS usage_events (
      id INTEGER PRIMARY KEY, at INTEGER NOT NULL, feature TEXT NOT NULL,
      model TEXT NOT NULL, counted INTEGER NOT NULL, outcome TEXT NOT NULL,
      status INTEGER, duration_ms INTEGER, items INTEGER
    );
    CREATE INDEX IF NOT EXISTS usage_events_at ON usage_events(at);`);
  const schema = {
    provider: "TEXT",
    error_category: "TEXT",
    requested_model: "TEXT",
    ai_type: "TEXT",
    resolved_model: "TEXT",
    cost: "REAL",
    input_tokens: "INTEGER",
    output_tokens: "INTEGER",
    total_tokens: "INTEGER",
    cached_tokens: "INTEGER",
    reasoning_tokens: "INTEGER",
    event_key: "TEXT",
  };
  try {
    db.exec("BEGIN IMMEDIATE");
    const existing = new Set(
      db
        .prepare("PRAGMA table_info(usage_events)")
        .all()
        .map((s) => s.name),
    );
    for (const [key, format] of Object.entries(schema))
      if (!existing.has(key))
        db.exec(`ALTER TABLE usage_events ADD COLUMN ${key} ${format}`);
    db.exec(
      "CREATE UNIQUE INDEX IF NOT EXISTS usage_event_key ON usage_events(event_key) WHERE event_key IS NOT NULL; COMMIT;",
    );
  } catch (error) {
    db.close();
    throw error;
  }
  const add =
    db.prepare(`INSERT OR IGNORE INTO usage_events(at,feature,model,counted,outcome,status,items,requested_model,ai_type,event_key)
                           VALUES(?,?,?,?,?,?,?,?,?,?)`);
  const update = db.prepare(
    "UPDATE usage_events SET outcome=?,status=?,duration_ms=?,provider=?,error_category=?,resolved_model=?,cost=?,input_tokens=?,output_tokens=?,total_tokens=?,cached_tokens=?,reasoning_tokens=? WHERE id=?",
  );
  return {
    db,
    start(
      {
        feature,
        model,
        requestedModel = null,
        counted = true,
        outcome = "pending",
        status = null,
        items = null,
        type = routerType(model),
        key = null,
      },
      now = Date.now(),
    ) {
      const result = add.run(
        now,
        feature,
        model,
        counted ? 1 : 0,
        outcome,
        status,
        items,
        requestedModel,
        type,
        key,
      );
      return result.changes ? Number(result.lastInsertRowid) : 0;
    },
    finish(id, outcome, status, duration, details = {}) {
      if (!id) return;
      update.run(
        outcome,
        status,
        duration,
        details.provider ?? null,
        details.category ?? null,
        details.model ?? null,
        details.cost ?? null,
        details.input ?? null,
        details.output ?? null,
        details.total ?? null,
        details.cached ?? null,
        details.reasoning ?? null,
        id,
      );
    },
    close() {
      db.close();
    },
  };
}
