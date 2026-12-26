import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";

let cached:
  | { file: string; mtime: number; size: number; names: Map<string, string> }
  | undefined;

// The CLI appends explicit renames here, independently of the history catalog.
// Reuse the existing state refresh and avoid scanning session transcripts.
export async function readThreadNames(
  ids: Iterable<string>,
  file = resolve(
    process.env.CODEX_HOME || resolve(homedir(), ".codex"),
    "session_index.jsonl",
  ),
) {
  try {
    const { mtimeMs: mtime, size } = await stat(
      /* turbopackIgnore: true */ file,
    );
    if (
      !cached ||
      cached.file !== file ||
      cached.mtime !== mtime ||
      cached.size !== size
    ) {
      const names = new Map<string, string>();
      for (const line of (
        await readFile(/* turbopackIgnore: true */ file, "utf8")
      ).split("\n")) {
        if (!line.trim()) continue;
        try {
          const { id, thread_name } = JSON.parse(line);
          if (typeof id === "string" && typeof thread_name === "string") {
            if (thread_name.trim()) names.set(id, thread_name.trim());
            else names.delete(id);
          }
        } catch {
          // An append can be in progress. The next change invalidates the cache.
        }
      }
      cached = { file, mtime, size, names };
    }
    const current: Record<string, string> = {};
    for (const id of ids) {
      const name = id && cached.names.get(id);
      if (name) current[id] = name;
    }
    return current;
  } catch {
    // The index is optional on older Codex versions.
    return {};
  }
}
