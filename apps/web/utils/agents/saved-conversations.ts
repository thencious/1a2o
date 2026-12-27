import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import type { AgentPreview, AgentsMetadata } from "./types";

type SavedConversation = Partial<
  Pick<
    AgentsMetadata["chats"][number],
    "model" | "effort" | "lastEndedAt" | "lastActivityAt"
  >
>;

async function catalogs(
  home = process.env.CODEX_SQLITE_HOME ||
    process.env.CODEX_HOME ||
    resolve(homedir(), ".codex"),
) {
  const files = await readdir(/* turbopackIgnore: true */ home).catch(() => []);
  return (pattern: RegExp) =>
    files
      .filter((file) => pattern.test(file))
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
      .map((file) => resolve(home, file));
}

// Renaming, reopening and streaming can all change a thread's updated_at.
// Read the actual turn ends in bulk without opening any conversations.
export async function readSavedConversations(ids: string[], home?: string) {
  const saved = new Map<string, SavedConversation>();
  const databases = await catalogs(home);
  const models = readCatalogRows(
    databases(/^state_\d+\.sqlite$/),
    ids,
    "SELECT id,model,reasoning_effort FROM threads WHERE id IN (SELECT value FROM json_each(?))",
  );
  for (const [id, { model, reasoning_effort: effort }] of models) {
    if (
      typeof model === "string" &&
      model &&
      typeof effort === "string" &&
      effort
    )
      saved.set(id, { model, effort });
  }
  const ends = readCatalogRows(
    databases(/^thread_history_\d+\.sqlite$/),
    ids,
    `SELECT thread_id AS id, MAX(completed_at) AS lastEndedAt,
            MAX(COALESCE(completed_at, started_at)) AS lastActivityAt
     FROM thread_turns
     WHERE thread_id IN (SELECT value FROM json_each(?))
     GROUP BY thread_id`,
    `SELECT thread_id AS id, MAX(completed_at) AS lastEndedAt
     FROM thread_turns
     WHERE thread_id IN (SELECT value FROM json_each(?))
       AND completed_at IS NOT NULL
     GROUP BY thread_id`,
  );
  for (const [id, { lastEndedAt, lastActivityAt }] of ends) {
    saved.set(id, {
      ...saved.get(id),
      ...(typeof lastEndedAt === "number" ? { lastEndedAt } : {}),
      ...(typeof lastActivityAt === "number" ? { lastActivityAt } : {}),
    });
  }
  return saved;
}

// Each subquery seeks directly to one saved thread or turn. Never load a
// transcript, an attachment body, tool arguments, or hidden reasoning here.
const previewSql = (times: boolean) => `
  SELECT t.thread_id AS id, t.status,
         ${
           times
             ? `MAX(COALESCE(t.started_at,0)*1000, COALESCE(t.completed_at,0)*1000,
                       COALESCE(u.created_at_ms,0), COALESCE(r.created_at_ms,0))`
             : "NULL"
} AS activity_ms,
         (SELECT substr(part.value ->> '$.text',1,640)
            FROM json_each(u.item_json,'$.content') part
           WHERE part.value ->> '$.type'='text' AND trim(part.value ->> '$.text')<>''
           LIMIT 1) AS prompt,
         u.item_json ->> '$.content[0].type' AS attachment,
         CASE WHEN r.rollout_ordinal > u.rollout_ordinal
              THEN substr(r.item_json ->> '$.text',1,640) END AS reply,
         CASE WHEN t.status='inProgress' THEN
           (SELECT item_type FROM thread_items
             WHERE thread_id=t.thread_id AND turn_id=t.turn_id
             ORDER BY rollout_ordinal DESC LIMIT 1) END AS activity
    FROM json_each(?) opened
    JOIN thread_turns t ON t.rowid=(
      SELECT rowid FROM thread_turns WHERE thread_id=opened.value
       ORDER BY rollout_ordinal DESC LIMIT 1)
    LEFT JOIN thread_items u ON u.rowid=(
      SELECT rowid FROM thread_items WHERE thread_id=t.thread_id AND item_type='userMessage'
       ORDER BY rollout_ordinal DESC LIMIT 1)
    LEFT JOIN thread_items r ON r.rowid=(
      SELECT rowid FROM thread_items WHERE thread_id=t.thread_id AND turn_id=t.turn_id
       AND item_type='agentMessage' ORDER BY rollout_ordinal DESC LIMIT 1)
`;

function previewLine(value: SQLOutputValue) {
  if (typeof value !== "string") return "";
  const text = value.replace(/\s+/gu, " ").trim();
  const characters = Array.from(text);
  return characters.length > 220
    ? characters.slice(0, 220).join("") + "…"
    : text;
}

function panelStatus(row: Record<string, SQLOutputValue>) {
  if (row.status === "failed") return "Failed";
  if (row.status === "interrupted") return "Stopped";
  if (row.status !== "inProgress") return previewLine(row.reply);
  switch (row.activity) {
    case "agentMessage":
      return previewLine(row.reply) || "Working…";
    case "webSearch":
      return "Searching the web…";
    case "fileChange":
      return "Editing files…";
    case "collabAgentToolCall":
      return "Working with agents…";
    case "requestUserInput":
      return "Waiting for your answer";
    default:
      return "Working…";
  }
}

export async function readPanelPreviews(ids: string[], home?: string) {
  const result = new Map<string, AgentPreview>();
  if (!ids.length) return result;
  const databases = await catalogs(home);
  const rows = readCatalogRows(
    databases(/^thread_history_\d+\.sqlite$/),
    ids,
    previewSql(true),
    previewSql(false),
  );
  for (const [id, row] of rows) {
    result.set(id, panelPreview(row));
  }
  return result;
}

export function panelPreview(
  row: Record<string, SQLOutputValue>,
): AgentPreview {
  const attachment =
    row.attachment === "image" || row.attachment === "localImage"
      ? "Image"
      : row.attachment === "audio"
        ? "Audio"
        : row.attachment && row.attachment !== "text"
          ? "Attachment"
          : "";
  return {
    prompt: previewLine(row.prompt) || attachment,
    response: panelStatus(row),
    working: row.status === "inProgress",
    ...(typeof row.activity_ms === "number" && row.activity_ms > 0
      ? { at: row.activity_ms }
      : {}),
  };
}

function readCatalogRows(
  files: string[],
  ids: string[],
  sql: string,
  legacySql?: string,
) {
  const entries = new Map<string, Record<string, SQLOutputValue>>();
  const missing = new Set(ids);
  for (const file of files) {
    if (!missing.size) break;
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(file, { readOnly: true });
      let statement;
      try {
        statement = db.prepare(sql);
      } catch (error) {
        if (!legacySql) throw error;
        statement = db.prepare(legacySql);
      }
      for (const row of statement.all(JSON.stringify([...missing]))) {
        if (typeof row.id !== "string") continue;
        missing.delete(row.id);
        entries.set(row.id, row);
      }
    } catch {
      // A missing table or older schema must not block opening the picker.
    } finally {
      db?.close();
    }
  }
  return entries;
}
