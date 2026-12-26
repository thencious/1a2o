import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import manifest from "@/public/open-todo-zero/offline-assets.json";
import { editorDocument } from "@/utils/todo/editor-document";
import { withAuth } from "@/utils/middleware";
import { getTodoState } from "@/utils/todo/storage";
import { getTodoPreferences } from "@/utils/todo/preferences";

export const GET = withAuth("todo-app", async (request) => {
  const workspace =
    request.nextUrl.searchParams.get("workspace") === "notes"
      ? "notes"
      : "tasks";
  const state = await getTodoState(request.auth.userId, workspace, {
    includeFolders: true,
  });
  const preferences = await getTodoPreferences(request.auth.userId);
  const template = await readFile(
    resolve(
      process.cwd(),
      `public/open-todo-zero/${workspace === "notes" ? "notes" : "index"}.html`,
    ),
    "utf8",
  );
  const html = editorDocument(template, manifest.version, {
    ...state,
    workspace,
    aiAvailable: Boolean(process.env.OPENROUTER_API_KEY),
    windowsNotifications: process.platform === "win32",
    preferences,
  });
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
});
