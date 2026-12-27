import { NextResponse } from "next/server";
import { readLabelColors } from "@/utils/automation/label-color-store";
import { withAuth } from "@/utils/middleware";
import {
  automationDomains,
  domainSchema,
  actionDomain,
} from "@/utils/automation/workspace";
import { deliveryIssues } from "@/utils/automation/event-queue";
import { functionCatalog } from "@/utils/automation/operation-service";
import {
  getWorkflows,
  readRuns,
  ownsWorkspace,
  savedGroupNames,
} from "@/utils/automation/workspace-store";
import { getCalendarCatalog } from "@/utils/calendar/month-service";
import { contactDirectory } from "@/utils/contacts/directory";
import { mergeContacts } from "@/utils/contacts/merge";
import { getTodoState } from "@/utils/todo/storage";

export const GET = withAuth("workspace-rules", async (request) => {
  const { userId } = request.auth;
  const query = request.nextUrl.searchParams;
  const options = { headers: { "Cache-Control": "private, no-store" } };
  const view = query.get("view");
  if (view === "label-colors") {
    return NextResponse.json(
      ownsWorkspace(userId) ? await readLabelColors(userId) : {},
      options,
    );
  }
  if (view === "groups") {
    if (!ownsWorkspace(userId)) return NextResponse.json([], options);
    return NextResponse.json(await savedGroupNames(userId), options);
  }
  if (view === "reviews") {
    if (!ownsWorkspace(userId)) return NextResponse.json([], options);
    const reviews = await Promise.all(
      automationDomains.map(async (domain) => {
        const { rules } = await getWorkflows(userId, domain);
        return rules.flatMap((r) =>
          r.promptReview
            ? [
                {
                  domain,
                  token: r.promptReview.token,
                },
              ]
            : [],
        );
      }),
    );
    return NextResponse.json(reviews.flat(), options);
  }
  if (view === "calendars") {
    if (!ownsWorkspace(userId))
      return NextResponse.json(
        { error: "Workspace access required." },
        { status: 403 },
      );
    const { calendars } = await getCalendarCatalog(userId, request.logger);
    return NextResponse.json(
      calendars.filter((c) => c.writable),
      options,
    );
  }
  if (view === "functions") {
    if (!ownsWorkspace(userId))
      return NextResponse.json(
        { error: "Workspace access required." },
        { status: 403 },
      );
    return NextResponse.json(functionCatalog(userId, request.logger), options);
  }
  if (view === "contacts") {
    if (!ownsWorkspace(userId))
      return NextResponse.json(
        { error: "Workspace access required." },
        { status: 403 },
      );
    const { accounts } = await contactDirectory(userId);
    const people = mergeContacts(accounts).map((person) => ({
      id: person.key,
      title: [person.name, person.profiles.map((p) => p.network).join(", ")]
        .filter(Boolean)
        .join(" · "),
    }));
    return NextResponse.json(people, options);
  }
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
          source: r.source,
          domain:
            r.action === "calendars.invite" ||
            (r.action === "general.input" &&
              r.source === "messages" &&
              r.draft?.target)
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
  if (domain.data === "mail" && !query.has("view") && !ownsWorkspace(userId)) {
    // Hosted accounts without a local rule book keep their provider editor.
    return NextResponse.json(
      { revision: "provider", enabled: true, rules: [], since: {} },
      options,
    );
  }
  if (query.get("view") === "history") {
    return NextResponse.json(
      [
        ...(await readRuns(userId)).filter((r) => r.source === domain.data),
        ...(await deliveryIssues(userId, domain.data)),
      ]
        .sort((a, b) => b.at - a.at)
        .map(({ draft, ...run }) => run),
      options,
    );
  }
  return NextResponse.json(
    await getWorkflows(userId, domain.data, true),
    options,
  );
});
