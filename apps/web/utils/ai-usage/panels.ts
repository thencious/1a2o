import "server-only";
import { createHash } from "node:crypto";
import { glob, open, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { Ledger } from "./ledger.mjs";
import { readCounters, type Counters } from "./meter.mjs";
import type { PlanUsage, PlanWindow } from "./metrics";

type Cursor = {
  offset: number;
  total: number;
  model: string;
  plan: PlanUsage | null;
};
type Step = { at: number; model: string; counts: Counters; key: string };
type Panel = { chat_id?: string; cwd?: string };

const cache = new Map<string, string>();
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const fresh = (): Cursor => ({
  offset: 0,
  total: 0,
  model: "Codex",
  plan: null,
});
let pending: Promise<PlanUsage | null> | undefined;
export function updatePanels(root: string, ledger: Ledger) {
  if (!pending) {
    pending = indexPanels(
      root,
      ledger,
      resolve(
        process.env.CODEX_HOME || resolve(homedir(), ".codex"),
        "sessions",
      ),
    ).finally(() => {
      pending = undefined;
    });
  }
  return pending;
}

export async function indexPanels(
  root: string,
  ledger: Ledger,
  sessions: string,
) {
  const { db } = ledger;
  db.exec(
    "CREATE TABLE IF NOT EXISTS panel_cursors (key TEXT PRIMARY KEY, state TEXT NOT NULL)",
  );
  const get = db.prepare("SELECT state FROM panel_cursors WHERE key=?");
  const save = db.prepare(
    "INSERT INTO panel_cursors(key,state) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET state=excluded.state",
  );
  let panels: Panel[] = [];
  try {
    panels = JSON.parse(
      await readFile(resolve(root, ".context/agents/panels.json"), "utf8"),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const actionDir = resolve(root, ".context/agent-actions").toLowerCase();
  // Routed AI actions already have their own measurement. A panel can also
  // appear more than once when a conversation is open in multiple editors.
  const ids = new Set<string>();
  for (const panel of panels) {
    if (
      panel.chat_id &&
      /^[a-f0-9-]{36}$/i.test(panel.chat_id) &&
      panel.cwd?.toLowerCase() !== actionDir
    )
      ids.add(panel.chat_id);
  }
  const files = await linkedFiles(sessions, ids);
  for (const [id, file] of files) {
    const key = hash(id);
    const stored = get.get(key)?.state;
    const cursor: Cursor =
      typeof stored === "string" ? JSON.parse(stored) : fresh();
    const original = cursor.offset;
    let steps: Step[];
    try {
      steps = await readIncrements(file, key, cursor);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        cache.delete(id);
        continue;
      }
      throw error;
    }
    if (cursor.offset === original && !steps.length) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const step of steps) {
        const row = ledger.start(
          {
            type: "agents",
            feature: "Agent conversations",
            model: step.model,
            key: step.key,
          },
          step.at,
        );
        ledger.finish(row, "recorded", null, null, step.counts);
      }
      save.run(key, JSON.stringify(cursor));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  const plan = db
    .prepare(
      "SELECT json_extract(state,'$.plan') AS plan FROM panel_cursors WHERE json_extract(state,'$.plan.at') IS NOT NULL ORDER BY json_extract(state,'$.plan.at') DESC LIMIT 1",
    )
    .get()?.plan;
  if (typeof plan !== "string") return null;
  const latest: PlanUsage = JSON.parse(plan);
  latest.windows = latest.windows.filter((w) => w.resetsAt > Date.now());
  return latest.windows.length ? latest : null;
}

async function linkedFiles(sessions: string, ids: Set<string>) {
  const files = new Map<string, string>();
  for (const [id, path] of cache) {
    if (!ids.has(id) || !path.startsWith(sessions)) cache.delete(id);
    else files.set(id, path);
  }
  if (files.size === ids.size) return files;
  for await (const relative of glob("????/??/??/rollout-*.jsonl", {
    cwd: sessions,
  })) {
    const id = relative.slice(-42, -6);
    if (!ids.has(id)) continue;
    const path = resolve(sessions, relative);
    files.set(id, path);
    cache.set(id, path);
    if (files.size === ids.size) break;
  }
  return files;
}

// Large transcripts can contain binary attachments. Only decode bounded usage
// records, retain a cursor at the last newline, and resume on the next read.
async function readIncrements(file: string, key: string, cursor: Cursor) {
  const handle = await open(file, "r");
  const steps: Step[] = [];
  try {
    const info = await handle.stat();
    if (cursor.offset > info.size) Object.assign(cursor, fresh());
    if (cursor.offset === info.size) return steps;
    let position = cursor.offset;
    const buffer = Buffer.allocUnsafe(512 * 1024);
    let tail = Buffer.alloc(0),
      skip = false;
    while (position < info.size) {
      const { bytesRead } = await handle.read(
        buffer,
        0,
        Math.min(buffer.length, info.size - position),
        position,
      );
      if (!bytesRead) break;
      const chunk = buffer.subarray(0, bytesRead);
      let start = 0;
      while (start < chunk.length) {
        const end = chunk.indexOf(10, start);
        const part = chunk.subarray(start, end === -1 ? chunk.length : end);
        if (tail.length + part.length > 64 * 1024) skip = true;
        if (end === -1) {
          if (!skip) tail = Buffer.concat([tail, part]);
          break;
        }
        if (!skip)
          inspect(
            tail.length ? Buffer.concat([tail, part]) : part,
            key,
            cursor,
            steps,
          );
        cursor.offset = position + end + 1;
        start = end + 1;
        tail = Buffer.alloc(0);
        skip = false;
      }
      position += bytesRead;
    }
    return steps;
  } finally {
    await handle.close();
  }
}

function inspect(line: Buffer, key: string, state: Cursor, steps: Step[]) {
  const prefix = line.subarray(0, 220);
  if (!prefix.includes('"token_count"') && !prefix.includes('"turn_context"'))
    return;
  const event = parseEvent(line);
  const payload = event?.payload;
  if (
    event?.type === "turn_context" &&
    typeof payload?.model === "string" &&
    /^[a-z0-9_:.+/-]{1,160}$/i.test(payload.model)
  ) {
    state.model = payload.model;
    return;
  }
  const at = Date.parse(event?.timestamp);
  if (
    event?.type !== "event_msg" ||
    payload?.type !== "token_count" ||
    !Number.isFinite(at)
  )
    return;
  const rate = payload.rate_limits;
  if (rate && (!rate.limit_id || rate.limit_id === "codex")) {
    const windows = [rate.primary, rate.secondary].flatMap(planWindow);
    if (windows.length) state.plan = { at, windows };
  }
  const total = payload.info?.total_token_usage?.total_tokens;
  if (!Number.isSafeInteger(total) || total <= state.total) return;
  const counts = readCounters({ usage: payload.info.last_token_usage });
  state.total = total;
  if (!counts.total) return;
  steps.push({ at, model: state.model, counts, key: hash(`${key}:${total}`) });
}
function parseEvent(line: Buffer) {
  try {
    return JSON.parse(line.toString("utf8"));
  } catch {
    return null;
  }
}
function planWindow(
  value:
    | { window_minutes?: number; used_percent?: number; resets_at?: number }
    | undefined,
): PlanWindow[] {
  const {
    window_minutes: minutes,
    used_percent: used,
    resets_at: seconds,
  } = value ?? {};
  if (
    typeof minutes !== "number" ||
    typeof used !== "number" ||
    typeof seconds !== "number" ||
    ![minutes, used, seconds].every(Number.isFinite) ||
    minutes <= 0 ||
    used < 0 ||
    used > 100 ||
    seconds <= 0
  )
    return [];
  return [{ minutes, used, resetsAt: seconds * 1000 }];
}
