"use server";
import { z } from "zod";
import { actionClientUser } from "./safe-action";
import { saveTodo, todoTask, analyzeTodo } from "./todo.validation";
import { requestTodoAnalysis } from "@/utils/todo/ai";
import { saveTodoState, appendWorkspaceItem } from "@/utils/todo/storage";
import {
  noteDocument,
  noteTitle,
} from "@/public/open-todo-zero/workspace-data.mjs";
import { SafeError } from "@/utils/error";

export const saveQuickNoteAction = actionClientUser
  .metadata({ name: "saveQuickNote" })
  .inputSchema(
    z.object({
      id: z.string().uuid(),
      text: z
        .string()
        .max(249_990)
        .refine((value) => !!value.trim()),
    }),
  )
  .action(async ({ ctx: { userId }, parsedInput: { id, text } }) => {
    const notes = noteDocument(text);
    const result = await appendWorkspaceItem(
      userId,
      {
        id,
        title: noteTitle(notes),
        notes,
        createdAt: Date.now(),
        completedAt: null,
      },
      "notes",
    );
    if (
      result.existing &&
      result.tasks.find((item) => item.id === id)?.notes !== notes
    )
      throw new SafeError("This note was already saved with different text.");
    return { id };
  });

export const saveNotesAction = actionClientUser
  .metadata({ name: "saveNotes" })
  .inputSchema(saveTodo)
  .action(async ({ ctx: { userId }, parsedInput }) =>
    saveTodoState(userId, parsedInput.revision, parsedInput.tasks, "notes", {
      includeFolders: true,
    }),
  );
export const noteToTaskAction = actionClientUser
  .metadata({ name: "noteToTask" })
  .inputSchema(z.object({ noteId: z.string().min(1).max(200), task: todoTask }))
  .action(async ({ ctx: { userId }, parsedInput }) =>
    appendWorkspaceItem(
      userId,
      {
        ...parsedInput.task,
        id: `note-task-${parsedInput.noteId}`,
        sourceNoteId: parsedInput.noteId,
      },
      "tasks",
    ),
  );
export const taskToNoteAction = actionClientUser
  .metadata({ name: "taskToNote" })
  .inputSchema(todoTask)
  .action(async ({ ctx: { userId }, parsedInput }) =>
    appendWorkspaceItem(
      userId,
      {
        id: `task-note-${parsedInput.id}`,
        sourceTaskId: parsedInput.id,
        title: parsedInput.title,
        notes: `# ${parsedInput.title}\n\n${parsedInput.notes}`,
        createdAt: Date.now(),
        completedAt: null,
      },
      "notes",
    ),
  );

export const analyzeNotesAction = actionClientUser
  .metadata({ name: "analyzeNoteTask" })
  .inputSchema(analyzeTodo)
  .action(async ({ ctx: { userId }, parsedInput }) =>
    requestTodoAnalysis(userId, parsedInput.request, "notes"),
  );
