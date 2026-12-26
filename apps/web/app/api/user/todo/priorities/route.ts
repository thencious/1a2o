import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { tasksByPriority } from "@/utils/todo/priorities";
import { getTodoState } from "@/utils/todo/storage";
import { taskSignals } from "@/utils/todo/task-signals";

export const GET = withAuth("todo/priorities", async (request) => {
  const { userId } = request.auth;
  const { tasks } = await getTodoState(userId);
  const signals = await taskSignals(userId, tasks);
  return NextResponse.json(tasksByPriority(tasks, signals), {
    headers: { "Cache-Control": "private, no-store" },
  });
});
