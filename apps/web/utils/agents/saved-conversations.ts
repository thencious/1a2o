import "server-only";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import type { AgentsMetadata } from "./types";

type SavedConversation = Partial<
  Pick<AgentsMetadata["chats"][number], "model" | "effort" | "lastEndedAt">
>;

// Renaming, reopening and streaming can all change a thread's updated_at.
// Read the actual turn ends in bulk without opening any conversations.
export async function readSavedConversations(
  ids: string[],
  home = process.env.CODEX_SQLITE_HOME ||
    process.env.CODEX_HOME ||
    resolve(homedir(), ".codex"),
) {
  const saved = new Map<string, SavedConversation>();
  const files = await readdir(/* turbopackIgnore: true */ home).catch(() => []);
  const databases = (pattern: RegExp) =>
    files
      .filter((file) => pattern.test(file))
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
      .map((file) => resolve(home, file));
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
    `SELECT thread_id AS id, MAX(completed_at) AS lastEndedAt
     FROM thread_turns
     WHERE thread_id IN (SELECT value FROM json_each(?))
       AND completed_at IS NOT NULL
     GROUP BY thread_id`,
  );
  for (const [id, { lastEndedAt }] of ends) {
    if (typeof lastEndedAt === "number")
      saved.set(id, { ...saved.get(id), lastEndedAt });
  }
  return saved;
}

function readCatalogRows(files: string[], ids: string[], sql: string) {
  const entries = new Map<string, Record<string, SQLOutputValue>>();
  const missing = new Set(ids);
  for (const file of files) {
    if (!missing.size) break;
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(file, { readOnly: true });
      for (const row of db.prepare(sql).all(JSON.stringify([...missing]))) {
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
