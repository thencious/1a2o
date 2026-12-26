import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { createHash, randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import type { z } from "zod";
import { SafeError } from "@/utils/error";
import { withFileLock } from "@/utils/storage/files.mjs";
import { todoTasks } from "@/utils/actions/todo.validation";
import { isNoteFolder } from "@/public/open-todo-zero/workspace-data.mjs";

export function assertTodoOwner(userId: string) {
  const owner =
    process.env.LOCAL_BEEPER_OWNER_ID || process.env.LOCAL_AGENTS_OWNER_ID;
  if (!userId || (owner && userId !== owner))
    throw new SafeError(
      "This checklist is available only to the installation's owner.",
    );
}
function path(userId: string, workspace: "tasks" | "notes" = "tasks") {
  assertTodoOwner(userId);
  return userDataFile("todo", userId, workspace === "notes" ? "-notes" : "");
}
export async function getTodoState(
  userId: string,
  workspace: "tasks" | "notes" = "tasks",
  { includeFolders = false } = {},
): Promise<{ revision: string; tasks: z.infer<typeof todoTasks> }> {
  const state = await readEncryptedJson<{ revision: string; tasks: unknown }>(
    path(userId, workspace),
    { allowLegacy: true },
  );
  if (state === undefined) return { revision: "initial", tasks: [] };
  if (typeof state.revision !== "string")
    throw new Error("Invalid checklist backup.");
  const items = todoTasks.parse(state.tasks);
  // The editor syncs structural rows too. Rules, transfers and chat operate on documents.
  const tasks =
    workspace === "notes" && !includeFolders
      ? items.filter((item) => !isNoteFolder(item))
      : items;
  return { revision: state.revision, tasks };
}

export async function saveTodoState(
  userId: string,
  revision: string,
  tasks: z.infer<typeof todoTasks>,
  workspace: "tasks" | "notes" = "tasks",
  { includeFolders = false } = {},
) {
  const file = path(userId, workspace);
  return withFileLock(file, async () => {
    const state = await getTodoState(userId, workspace, {
      includeFolders: true,
    });
    if (state.revision !== revision)
      throw new SafeError(
        "Checklist changed in another window. Your edits remain saved on this device; reload to reconcile them.",
      );
    const validated = todoTasks.parse(
      workspace === "notes" && !includeFolders
        ? [
            ...tasks.filter((item) => !isNoteFolder(item)),
            ...state.tasks.filter(isNoteFolder),
          ]
        : tasks,
    );
    if (JSON.stringify(validated) === JSON.stringify(state.tasks))
      return { revision: state.revision };
    const updated = { revision: randomUUID(), tasks: validated };
    if (state.revision !== "initial") {
      const history = resolve(
        dirname(file),
        "history",
        createHash("sha256").update(userId).digest("hex"),
        `${workspace}-${Date.now()}-${encodeURIComponent(state.revision)}.json`,
      );
      await writeEncryptedJson(history, state);
    }
    await writeEncryptedJson(file, updated);
    return { revision: updated.revision };
  });
}

export async function appendWorkspaceItem(
  userId: string,
  item: z.infer<typeof todoTasks>[number],
  workspace: "tasks" | "notes",
) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const state = await getTodoState(userId, workspace);
    if (state.tasks.some((existing) => existing.id === item.id))
      return { ...state, existing: true };
    try {
      const saved = await saveTodoState(
        userId,
        state.revision,
        [item, ...state.tasks],
        workspace,
      );
      return {
        revision: saved.revision,
        tasks: [item, ...state.tasks],
        existing: false,
      };
    } catch (error) {
      const latest = await getTodoState(userId, workspace);
      if (latest.revision === state.revision || attempt === 4) throw error;
    }
  }
  throw new SafeError("Could not add the item. Your original is unchanged.");
}
