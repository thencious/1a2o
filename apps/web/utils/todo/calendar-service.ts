import "server-only";
import { randomUUID, createHash } from "node:crypto";
import type { Logger } from "@/utils/logger";
import { SafeError } from "@/utils/error";
import {
  getCalendarMonth,
  getMonthWriteTarget,
  saveMonthEvent,
} from "@/utils/calendar/month-service";
import { TZDate } from "@date-fns/tz";
import type { SaveMonthEvent } from "@/utils/actions/calendar-month.validation";
import { getTodoState, saveTodoState } from "./storage";
import {
  type CalendarTarget,
  updateTodoIntegration,
  getTodoIntegration,
} from "./integration-store";
import {
  calendarDayRange,
  possibleCalendarDuplicate,
  taskCalendarProposal,
  eventOnProposalDays,
} from "./calendar-matching";
import type { CalendarCandidate, TodoCalendarResult } from "./calendar-types";

export async function syncTodoCalendar(
  userId: string,
  taskId: string,
  logger: Logger,
  choice?: {
    hash: string;
    decision: "update" | "keep" | "skip" | "create";
    eventId?: string;
    calendarKey?: string;
    etag?: string;
  },
  selectedTarget?: CalendarTarget,
  modeForRule?: "timed" | "all_day" | "duplicates",
  deferReview = false,
  beforeWrite?: () => Promise<void>,
): Promise<TodoCalendarResult> {
  return updateTodoIntegration(userId, async (state, checkpoint) => {
    const tasks = (await getTodoState(userId)).tasks,
      task = tasks.find((item) => item.id === taskId),
      proposal = task && taskCalendarProposal(task, state.timezone);
    if (
      (modeForRule === "timed" && proposal?.allDay) ||
      (modeForRule === "all_day" && !proposal?.allDay)
    )
      return { kind: "disabled", taskId, reason: "timing_or_rules" };
    if (!proposal) {
      if (choice)
        throw new SafeError(
          "The task, its automations, or its default calendar changed. Check the suggestion again; nothing was updated.",
        );
      delete state.pending[taskId];
      return { kind: "disabled", taskId, reason: "timing_or_rules" };
    }
    const selected = selectedTarget
      ? await getMonthWriteTarget(
          userId,
          selectedTarget.connectionId,
          selectedTarget.calendarId,
          logger,
        )
      : undefined;
    if (selectedTarget) {
      state.taskCalendars ??= {};
      state.taskCalendars[taskId] = selectedTarget;
    }
    const mode =
      state.calendarMode ?? (state.defaultCalendar ? "default" : null);
    if (mode === "off" && !selectedTarget)
      return { kind: "disabled", taskId, reason: "off" };
    const selectedCalendar =
      state.taskCalendars?.[taskId] ||
      state.links[taskId]?.target ||
      (mode !== "ask" ? state.defaultCalendar : null);
    if (!selectedCalendar) return { kind: "needs-calendar", taskId };
    if (choice && proposal.hash !== choice.hash)
      throw new SafeError(
        "The task changed. Check its calendar suggestion again.",
      );
    if (
      state.links[taskId]?.hash === proposal.hash ||
      state.dismissed[taskId] === proposal.hash
    )
      return { kind: "unchanged", taskId };
    const range = calendarDayRange(proposal);
    const link = state.links[taskId];
    const linkedTarget = link
      ? await getMonthWriteTarget(
          userId,
          link.target.connectionId,
          link.target.calendarId,
          logger,
        )
      : undefined;
    const loaded =
      linkedTarget && link
        ? {
            calendars: [linkedTarget.calendar],
            events: [
              await linkedTarget.provider.readEvent(
                linkedTarget.calendar,
                link.eventId,
              ),
            ],
            warnings: [],
          }
        : await getCalendarMonth(userId, range.start, range.end, logger);
    const candidates: CalendarCandidate[] = loaded.events
      .flatMap((event) => {
        const calendar = loaded.calendars.find(
          (item) => item.id === event.calendarKey,
        );
        if (!calendar) return [];
        return (link?.eventId === event.id &&
          link.target.calendarId === calendar.calendarId &&
          link.target.connectionId === calendar.connectionId) ||
          (eventOnProposalDays(proposal, event) &&
            possibleCalendarDuplicate(proposal, event))
          ? [{ calendar, event }]
          : [];
      })
      .filter(
        (candidate, index, all) =>
          all.findIndex(
            (other) =>
              other.calendar.id === candidate.calendar.id &&
              other.event.id === candidate.event.id,
          ) === index,
      );
    const otherTasks = tasks
      .filter((other) => {
        if (other.id === taskId || other.completedAt) return false;
        const otherProposal = taskCalendarProposal(other, state.timezone),
          deadline = other.deadline as { at?: number } | undefined;
        const start =
          (otherProposal?.allDay
            ? calendarDayRange(otherProposal).start
            : otherProposal?.start) ||
          (Number.isFinite(deadline?.at)
            ? new Date(deadline!.at!).toISOString()
            : null);
        if (!start) return false;
        return (
          Date.parse(start) >= Date.parse(range.start) &&
          Date.parse(start) < Date.parse(range.end) &&
          possibleCalendarDuplicate(proposal, {
            title: otherProposal?.title || other.title,
            start,
            end:
              otherProposal?.end ||
              new Date(Date.parse(start) + 60_000).toISOString(),
          })
        );
      })
      .map((other) => other.title);
    const linked =
      link &&
      candidates.find(
        ({ event, calendar }) =>
          event.id === link.eventId &&
          calendar.connectionId === link.target.connectionId &&
          calendar.calendarId === link.target.calendarId,
      );
    if (!linked && loaded.warnings.length)
      throw new SafeError(
        "Could not check every connected calendar for duplicates. Nothing was added. Check calendar access and retry.",
      );
    if (link && !linked && !choice)
      throw new SafeError(
        "The linked event could not be found. Refresh the calendar and retry.",
      );
    if (
      linked &&
      !choice &&
      (!linked.calendar.writable ||
        !linked.event.editable ||
        !linked.event.etag)
    )
      throw new SafeError("The linked calendar event is read-only.");
    if (!linked && (candidates.length || otherTasks.length) && !choice) {
      const prompt = {
        taskId,
        taskTitle: task!.title,
        proposal,
        candidates,
        otherTasks,
      };
      if (!deferReview) {
        await beforeWrite?.();
        state.pending[taskId] = prompt;
      }
      return { kind: "duplicate", taskId, prompt };
    }
    if (modeForRule === "duplicates") return { kind: "unchanged", taskId };
    if (choice?.decision === "skip") {
      await beforeWrite?.();
      state.dismissed[taskId] = proposal.hash;
      delete state.pending[taskId];
      return { kind: "skipped", taskId };
    }
    if (choice && !state.pending[taskId])
      throw new SafeError(
        "This calendar suggestion has expired. Check again before saving.",
      );
    const candidate = choice?.eventId
      ? candidates.find(
          (item) =>
            item.event.id === choice.eventId &&
            item.calendar.id === choice.calendarKey,
        )
      : undefined;
    if (
      choice &&
      (choice.decision === "update" || choice.decision === "keep")
    ) {
      if (!candidate || candidate.event.etag !== choice.etag)
        throw new SafeError(
          "The existing event changed. Check the suggestion again before updating it.",
        );
      if (choice.decision === "keep") {
        await beforeWrite?.();
        state.links[taskId] = {
          hash: proposal.hash,
          eventId: candidate.event.id,
          target: {
            connectionId: candidate.calendar.connectionId,
            calendarId: candidate.calendar.calendarId,
          },
          start: candidate.event.start,
          allDay: candidate.event.allDay,
        };
        delete state.pending[taskId];
        return { kind: "unchanged", taskId, eventId: candidate.event.id };
      }
      if (!candidate.calendar.writable || !candidate.event.editable)
        throw new SafeError(
          "This existing event is read-only. Choose another event or keep it unchanged.",
        );
    }
    const target =
      candidate && choice?.decision === "update"
        ? {
            connectionId: candidate.calendar.connectionId,
            calendarId: candidate.calendar.calendarId,
          }
        : linked?.calendar
          ? {
              connectionId: linked.calendar.connectionId,
              calendarId: linked.calendar.calendarId,
            }
          : selectedCalendar;
    // All provider reads, including the permission lookup, belong before
    // the write boundary. A failed lookup is safe to repeat.
    const resolved =
      linkedTarget ??
      (target === selectedTarget ? selected : undefined) ??
      (await getMonthWriteTarget(
        userId,
        target.connectionId,
        target.calendarId,
        logger,
      ));
    const key = createHash("sha256")
      .update(JSON.stringify([taskId, proposal.hash, target]))
      .digest("hex");
    const requestId = state.requests[key] ?? randomUUID();
    state.requests[key] = requestId;
    await checkpoint();
    const latest = (await getTodoState(userId)).tasks.find(
      (item) => item.id === taskId,
    );
    if (
      !latest ||
      taskCalendarProposal(latest, state.timezone)?.hash !== proposal.hash
    )
      throw new SafeError(
        "The task changed while calendars were being checked. Nothing was added; retry the suggestion.",
      );
    const existing =
      choice?.decision === "update" ? candidate?.event : linked?.event;
    const end =
      existing && task!.deadlineOverride && !existing.allDay && !proposal.allDay
        ? new Date(
            Date.parse(proposal.start) +
              Date.parse(existing.end) -
              Date.parse(existing.start),
          ).toISOString()
        : proposal.end;
    await beforeWrite?.();
    const result = await saveMonthEvent(
      userId,
      {
        ...target,
        requestId,
        eventId: existing?.id,
        etag: existing?.etag,
        title: proposal.title,
        start: proposal.start,
        end,
        timezone: proposal.timezone,
        allDay: proposal.allDay,
        description:
          existing?.description ??
          `${proposal.kind === "deadline" ? "Task deadline" : "Task event"} from 1a2o.\n\n${task!.notes}`.slice(
            0,
            20_000,
          ),
        location: existing?.location ?? "",
        guests: existing?.guests ?? [],
      },
      logger,
      resolved,
    );
    state.links[taskId] = {
      hash: proposal.hash,
      eventId: result.id,
      target,
      start: proposal.start,
      allDay: proposal.allDay,
    };
    delete state.pending[taskId];
    return { kind: "created", taskId, eventId: result.id };
  });
}

// Calendar UI writes and task-driven writes share the provider service. Only a
// UI edit needs to project the saved interval back into the linked checklist.
export async function saveCalendarAndLinkedTasks(
  userId: string,
  input: SaveMonthEvent,
  logger: Logger,
) {
  const owner =
    process.env.LOCAL_BEEPER_OWNER_ID || process.env.LOCAL_AGENTS_OWNER_ID;
  const matches = (link: { eventId: string; target: CalendarTarget }) =>
    link.eventId === input.eventId &&
    link.target.connectionId === input.connectionId &&
    link.target.calendarId === input.calendarId;
  if (
    !input.eventId ||
    (owner && userId !== owner) ||
    !Object.values((await getTodoIntegration(userId)).links).some(matches)
  )
    return saveMonthEvent(userId, input, logger);
  return updateTodoIntegration(userId, async (state) => {
    const result = await saveMonthEvent(userId, input, logger);
    const ids = Object.keys(state.links).filter((id) =>
      matches(state.links[id]),
    );
    const tz = input.timezone || state.timezone;
    const [y, m, d] = input.start.slice(0, 10).split("-").map(Number);
    const at = input.allDay
      ? +new TZDate(y, m - 1, d, 0, 0, 0, tz)
      : Date.parse(input.start);
    const local = new TZDate(at, tz);
    const pad = (v: number) => String(v).padStart(2, "0");
    const localText =
      local.getFullYear() +
      "-" +
      pad(local.getMonth() + 1) +
      "-" +
      pad(local.getDate()) +
      "T" +
      pad(local.getHours()) +
      ":" +
      pad(local.getMinutes());
    for (let attempt = 0; ; attempt++) {
      const { tasks, revision } = await getTodoState(userId);
      const next = tasks.map((task) =>
        ids.includes(task.id)
          ? {
              ...task,
              updatedAt: Date.now(),
              deadlineOverride: true,
              alerted: null,
              calendarTiming: {
                start: input.start,
                end: input.end,
                allDay: input.allDay,
                timezone: tz,
              },
              deadline: {
                at,
                local: localText,
                kind: "calendar",
                source: "manual",
                expression: "Linked calendar event",
                key: `calendar:${at}`,
                anchor: Date.now(),
                parserVersion: 3,
              },
            }
          : task,
      );
      try {
        await saveTodoState(userId, revision, next);
      } catch (error) {
        if (attempt < 4 && (await getTodoState(userId)).revision !== revision)
          continue;
        throw error;
      }
      for (const task of next.filter((task) => ids.includes(task.id))) {
        const link = state.links[task.id];
        link.start = input.start;
        link.allDay = input.allDay;
        const proposal = taskCalendarProposal(task, state.timezone);
        if (proposal) link.hash = proposal.hash;
        delete state.pending[task.id];
      }
      return result;
    }
  });
}

export async function queueCalendarReview(
  userId: string,
  prompt: import("./calendar-types").CalendarPrompt,
) {
  return updateTodoIntegration(userId, async (state) => {
    const { taskId, proposal } = prompt;
    const task = (await getTodoState(userId)).tasks.find(
      (t) => t.id === taskId,
    );
    if (
      !task ||
      task.completedAt ||
      taskCalendarProposal(task, state.timezone)?.hash !== proposal.hash ||
      state.links[taskId]?.hash === proposal.hash ||
      state.dismissed[taskId] === proposal.hash
    )
      throw new SafeError("This calendar conflict is no longer current.");
    state.pending[taskId] = prompt;
  });
}
