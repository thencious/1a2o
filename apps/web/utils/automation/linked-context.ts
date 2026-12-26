import "server-only";
import { getCalendarMonth } from "@/utils/calendar/month-service";
import { contactDirectory } from "@/utils/contacts/directory";
import { contactValues, mergeContacts } from "@/utils/contacts/merge";
import { getTodoState } from "@/utils/todo/storage";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";
import { taskContext } from "./task-context";
import { calendarItems } from "./calendar-context";
import { contactRuleItem } from "./contact-context";
import { labelLookup } from "./label-store";
import { contextQuery, type ContextQuery, recentWindow } from "./context-query";
import { linkedMail } from "./linked-mail";
import { linkedMessages } from "./linked-messages";
import { linkedAgents } from "./linked-agents";
import { calendarContextDays, type LinkedTab } from "./workspace";
import { addDays, startOfDay } from "date-fns";

export async function linkedRecords(
  userId: string,
  link: LinkedTab,
  logger: Logger,
) {
  const query = contextQuery(link);
  if (query.empty) return [];
  switch (link.tab) {
    case "mail":
      return linkedMail(userId, query, logger);
    case "messages":
      return linkedMessages(userId, query);
    case "tasks":
    case "notes":
      return documents(userId, link.tab, query);
    case "calendars":
      return events(userId, query, logger);
    case "contacts":
      return contacts(userId, query);
    case "agents":
      return linkedAgents(userId, query);
  }
}

async function documents(
  userId: string,
  tab: "tasks" | "notes",
  query: ContextQuery,
) {
  const { tasks } = await getTodoState(userId, tab);
  const window = recentWindow<unknown>(query.limit);
  for (const task of tasks) {
    if (!task.title.trim() && !task.notes.trim()) continue;
    const { title, start, estimatedSeconds, timing, completedAt } =
      taskContext(task);
    const updatedAt = Number(task.updatedAt) || task.createdAt;
    const data = {
      title,
      text: task.notes,
      createdAt: task.createdAt,
      updatedAt,
      ...(tab === "tasks" && {
        start,
        timing,
        estimatedSeconds,
        completedAt,
        priority: typeof task.priority === "string" ? task.priority : undefined,
      }),
    };
    if (query.matches(data)) window.add(task.id, updatedAt, data);
  }
  return window.items();
}

async function contacts(userId: string, query: ContextQuery) {
  const { accounts } = await contactDirectory(userId);
  const synced = new Map(
    accounts.map((a) => [a.id, Date.parse(a.fetchedAt ?? "") || 0]),
  );
  const window = recentWindow<unknown>(query.limit);
  for (const person of mergeContacts(accounts)) {
    const item = contactRuleItem(person);
    const sources = person.profiles.flatMap((p) => p.sources);
    const names = contactValues(person, "name");
    const emails = contactValues(person, "email");
    const networks = [...new Set(person.profiles.map((p) => p.network))];
    const accounts = [...new Set(sources.map((s) => s.account.name))];
    const usernames = contactValues(person, "username");
    const links = [...new Set(person.profiles.flatMap((p) => p.links))];
    const details = [
      ...new Set(
        sources.flatMap(({ contact }) =>
          Object.entries(contact.details ?? {})
            .filter(([label]) => label !== "Messaging profiles")
            .flatMap(([name, values]) =>
              values.map((value) => `${name}: ${value}`),
            ),
        ),
      ),
    ];
    const text = [item.text, ...names, ...usernames, ...links, ...details]
      .filter(Boolean)
      .join("\n");
    if (
      !query.matches(
        { ...item, text },
        {
          sender: [person.name, ...names],
          email: emails,
          network: networks,
          account: accounts,
        },
      )
    )
      continue;
    const connectedOn = contactValues(person, "connectedOn");
    const lastEditedAt = Math.max(
      0,
      ...sources.map(({ contact }) => contact.lastEditedAt ?? 0),
    );
    const at =
      Math.max(lastEditedAt, ...connectedOn.map((s) => Date.parse(s) || 0)) ||
      Math.max(0, ...sources.map((s) => synced.get(s.account.id) ?? 0));
    window.add(person.key, at, {
      name: person.name,
      names,
      emails,
      phones: contactValues(person, "phoneNumber"),
      companies: contactValues(person, "company"),
      positions: contactValues(person, "position"),
      usernames,
      links,
      networks,
      accounts,
      connectedOn,
      lastEditedAt: lastEditedAt || undefined,
      details,
    });
  }
  return window.items();
}

async function events(userId: string, query: ContextQuery, logger: Logger) {
  const { past, ahead } = query.calendarDays ?? calendarContextDays;
  const today = startOfDay(new Date());
  const start = addDays(today, -past);
  const end = addDays(today, ahead + 1);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()))
    throw new SafeError("Choose a shorter calendar date range.");
  const [month, labelsFor] = await Promise.all([
    getCalendarMonth(userId, start.toISOString(), end.toISOString(), logger),
    labelLookup(userId, "calendars"),
  ]);
  if (
    month.unavailableAccounts?.some((a) =>
      query.possible({ account: a.email, network: a.provider }),
    ) ||
    month.unavailableCalendarIds?.some((id) => {
      const calendar = month.calendars.find((c) => c.id === id);
      return (
        !calendar ||
        query.possible({
          account: calendar.accountEmail,
          network: calendar.provider,
        })
      );
    })
  )
    throw new SafeError(
      "Some calendars could not be read for this automation. Check their connections or filter by account.",
    );
  const window = recentWindow<unknown>(query.limit);
  for (const { event, fields } of calendarItems(month)) {
    const text = [event.description, event.location, event.guests.join(", ")]
      .filter(Boolean)
      .join("\n");
    const labels = labelsFor(fields.itemId);
    if (!query.matches({ ...fields, text, labels }, { email: event.guests }))
      continue;
    const at =
      Date.parse(event.modifiedAt ?? "") ||
      Date.parse(event.createdAt ?? "") ||
      Date.parse(event.start);
    window.add(fields.itemId, at, {
      title: fields.title,
      account: fields.account,
      network: fields.network,
      start: event.start,
      end: event.end,
      timing: fields.timing,
      location: event.location,
      guests: event.guests,
      description: event.description,
      recurring: event.recurring,
      conferenceUrl: event.conferenceUrl,
      updatedAt: event.modifiedAt,
      labels,
    });
  }
  return window.items();
}
