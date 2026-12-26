import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { getTodoState } from "@/utils/todo/storage";
import { isNoteFolder } from "@/public/open-todo-zero/workspace-data.mjs";
export const GET = withAuth("workspace/state", async (request) => {
  const workspace =
    request.nextUrl.searchParams.get("workspace") === "notes"
      ? "notes"
      : "tasks";
  const snapshot = await getTodoState(request.auth.userId, workspace, {
    includeFolders: true,
  });
  if (
    workspace === "notes" &&
    request.nextUrl.searchParams.get("view") === "history"
  ) {
    return NextResponse.json(
      snapshot.tasks
        .filter((item) => !isNoteFolder(item) && !item.recoveredFrom)
        .map(({ id, title, notes, createdAt, updatedAt }) => ({
          id,
          title,
          notes,
          createdAt,
          updatedAt,
        })),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return NextResponse.json(
    { ...snapshot, workspace },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
