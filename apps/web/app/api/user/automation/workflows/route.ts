import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { domainSchema, actionDomain } from "@/utils/automation/workspace";
import { getWorkflows, readRuns } from "@/utils/automation/workspace-store";
import { getTodoState } from "@/utils/todo/storage";

export const GET = withAuth("workspace-rules", async (request) => {
  const { userId } = request.auth;
  const query = request.nextUrl.searchParams;
  const options = { headers: { "Cache-Control": "private, no-store" } };
  const view = query.get("view");
  if (view === "notes" || view === "tasks") {
    const { tasks } = await getTodoState(userId, view);
    return NextResponse.json(
      tasks.map((t) => ({ id: t.id, title: t.title })),
      options,
    );
  }
  if (query.get("view") === "drafts") {
    const runs = await readRuns(userId);
    return NextResponse.json(
      runs
        .filter((r) => r.status === "draft" && r.draft)
        .map((r) => ({
          id: r.id,
          domain:
            r.action === "calendars.invite"
              ? "messages"
              : actionDomain(r.action),
          action: r.action,
          name: r.name,
          at: r.at,
          ...r.draft,
        })),
      options,
    );
  }
  const domain = domainSchema.safeParse(query.get("domain"));
  if (!domain.success)
    return NextResponse.json({ error: "Choose a tab." }, { status: 400 });
  if (query.get("view") === "history") {
    return NextResponse.json(
      (await readRuns(userId))
        .filter((r) => r.source === domain.data)
        .map(({ draft, ...run }) => run),
      options,
    );
  }
  return NextResponse.json(await getWorkflows(userId, domain.data), options);
});
