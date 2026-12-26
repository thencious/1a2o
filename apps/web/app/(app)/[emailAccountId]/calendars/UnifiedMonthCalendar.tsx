"use client";

import {
  AlertRetry,
  WorkspaceAlert,
} from "@/components/workspace/WorkspaceAlerts";
import { RuleDraftStrip } from "@/components/RuleDraftStrip";
import { ViewSwitcher } from "@/components/workspace/ViewSwitcher";

import { useEffect, useRef, useState, useMemo } from "react";
import {
  type CalendarView,
  calendarViews,
  monthView,
  useDefaultCalendarView,
} from "@/hooks/useWorkspaceViewDefaults";
import { useMinuteClock } from "@/hooks/useMinuteClock";
import Link from "next/link";
import { addDays, addMonths, format, startOfDay, startOfWeek } from "date-fns";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { WeekCalendar, type CalendarGridProps } from "./WeekCalendar";
import { MonthCalendarGrid } from "./MonthCalendarGrid";
import styles from "./calendar.module.css";
import { DayCalendarTimeline } from "./DayCalendarTimeline";
import {
  calendarColors,
  calendarEventLookup,
  monthDays,
} from "@/utils/calendar/month-utils";
import type { MonthEvent } from "@/utils/calendar/month-types";
import { MonthEventEditor } from "./MonthEventEditor";
import { useCalendarVisibility } from "@/hooks/useCalendarVisibility";
import { useCalendarMonth } from "@/hooks/useCalendarMonth";
import { useCalendarDefaults } from "@/hooks/useCalendarDefaults";
import { useCalendarEventDrag } from "@/hooks/useCalendarEventDrag";
import { preferredCalendar } from "@/utils/calendar/defaults";
import { HomeCalendar } from "../home/HomeCalendar";

export function UnifiedMonthCalendar({
  userId,
  homeTime,
}: {
  userId: string;
  homeTime?: Date;
}) {
  const [showCalendars, setShowCalendars] = useState(false);
  const [month, setMonth] = useState(() => homeTime ?? new Date());
  const today = homeTime ? format(homeTime, "yyyy-MM-dd") : undefined;
  const previousDay = useRef(today);
  useEffect(() => {
    if (today && previousDay.current !== today) {
      const previous = previousDay.current;
      setMonth((day) =>
        format(day, "yyyy-MM-dd") === previous ? new Date() : day,
      );
      previousDay.current = today;
    }
  }, [today]);
  const [defaultView] = useDefaultCalendarView();
  const [viewOverride, setView] = useState<CalendarView>();
  const { value: view, frequency } =
    calendarViews.find(
      (item) => item.value === (viewOverride ?? defaultView),
    ) ?? monthView;
  const monthly = view === "month";
  const section = useRef<HTMLElement>(null);
  const [editor, setEditor] = useState<{
    key: string;
    day: Date;
    event?: MonthEvent;
    copyOf?: MonthEvent;
    initialContent?: { title: string; description: string };
    hour?: number;
    duration?: number;
    allDay?: boolean;
    deletePrompt?: boolean;
  }>();
  const [agenda, setAgenda] = useState<Date>();
  // Day and Week share a cache entry, including when stepping through the week.
  const days = useMemo(() => {
    if (monthly) return monthDays(month);
    const start = startOfWeek(month);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [month, monthly]);
  const params = new URLSearchParams({
    start: days[0].toISOString(),
    end: addDays(days.at(-1)!, 1).toISOString(),
  });
  const { data, error, isLoading, isValidating, mutate } = useCalendarMonth(
    userId,
    params,
  );
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("zenro-note-task-transfer");
    channel.onmessage = ({ data }) => {
      if (data?.workspace === "calendars") mutate();
    };
    return () => channel.close();
  }, [mutate]);
  function refreshTasks() {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("zenro-note-task-transfer");
    channel.postMessage({ workspace: "tasks" });
    channel.close();
  }
  const calendars = data?.calendars ?? [];
  const selectedCalendar = calendars.find(
    (c) => c.id === editor?.event?.calendarKey,
  );
  const { data: defaults } = useCalendarDefaults();
  const { hidden } = useCalendarVisibility(calendars);
  const colors = calendarColors(calendars, hidden);
  const visible = useMemo(
    () => calendars.filter((calendar) => !hidden.includes(calendar.id)),
    [calendars, hidden],
  );
  const visibleIds = useMemo(
    () => new Set(visible.map((calendar) => calendar.id)),
    [visible],
  );
  const creationCalendars = calendars.filter(
    (calendar) =>
      visibleIds.has(calendar.id) ||
      calendar.id === defaults?.defaultCalendarId,
  );
  const drag = useCalendarEventDrag(
    calendars,
    async (saved, original, copy) => {
      if (!copy) refreshTasks();
      await mutate(
        (current) =>
          current
            ? {
                ...current,
                events: [
                  ...current.events.filter(
                    (event) =>
                      copy ||
                      event.id !== original.id ||
                      event.calendarKey !== original.calendarKey,
                  ),
                  saved,
                ],
              }
            : current,
        { revalidate: false },
      );
      mutate().catch(() => {});
    },
    preferredCalendar(creationCalendars, defaults?.defaultCalendarId ?? null)
      ?.id,
  );
  const events = useMemo(() => {
    const displayed = drag.previews.reduce<MonthEvent[]>(
      (current, change) => [
        ...current.filter(
          (e) =>
            (e.id !== change.saved.id ||
              e.calendarKey !== change.saved.calendarKey) &&
            (change.copy ||
              e.id !== change.original.id ||
              e.calendarKey !== change.original.calendarKey),
        ),
        change.saved,
      ],
      data?.events ?? [],
    );
    return displayed.filter((event) => visibleIds.has(event.calendarKey));
  }, [data?.events, drag.previews, visibleIds]);
  const newEvent = (day: Date, hour = 9, duration = 60, allDay = false) =>
    setEditor({ key: crypto.randomUUID(), day, hour, duration, allDay });
  const openEvent = (event: MonthEvent, day: Date) => {
    setEditor({ key: crypto.randomUUID(), day, event });
  };
  const forDay = useMemo(
    () => calendarEventLookup(days, events),
    [days, events],
  );
  const visibleEvents = view === "day" ? forDay(month) : events;
  const grid: CalendarGridProps = {
    days,
    forDay,
    colors,
    drag,
    onDay: setAgenda,
    onOpen: openEvent,
    onNew: newEvent,
    writable: creationCalendars.some((calendar) => calendar.writable),
  };
  const navigate = (offset: number) =>
    setMonth((previous) =>
      monthly
        ? addMonths(previous, offset)
        : addDays(previous, offset * (view === "week" ? 7 : 1)),
    );
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      const target = e.target;
      if (
        !(target instanceof HTMLElement) ||
        (homeTime
          ? !target.closest('[data-home-section="calendars"]')
          : !section.current?.getClientRects().length ||
            !location.pathname.endsWith("/calendars")) ||
        editor ||
        agenda ||
        document.querySelector('[role="dialog"]') ||
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        target.isContentEditable ||
        target.closest("input,textarea,select") ||
        e.altKey ||
        e.shiftKey
      )
        return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key !== "n") return;
      const focused = target.closest<HTMLElement>("[data-calendar-event-id]");
      const event =
        focused &&
        events.find(
          (item) =>
            item.id === focused.dataset.calendarEventId &&
            item.calendarKey === focused.dataset.calendarKey,
        );
      const slot = target.closest<HTMLElement>("[data-slot]");
      const nextView = calendarViews.find(
        (option) => option.shortcut === key.toUpperCase(),
      );
      if (key === "c" || key === "n") {
        if (!creationCalendars.some((c) => c.writable)) return;
        newEvent(
          slot ? new Date(Number(slot.dataset.day)) : month,
          slot ? Number(slot.dataset.slot) / 2 : 9,
        );
      } else if (!homeTime && nextView) setView(nextView.value);
      else if (key === "t") setMonth(new Date());
      else if (key === "arrowleft" || key === "arrowright") {
        const direction = key === "arrowleft" ? -1 : 1;
        if (homeTime) setMonth(addDays(month, direction));
        else navigate(direction);
      } else if (
        event &&
        (key === "e" || key === "delete" || key === "backspace")
      ) {
        const remove = key !== "e";
        if (remove && (!(event.deletable ?? event.editable) || !event.etag))
          return;
        setEditor({
          key: crypto.randomUUID(),
          day: month,
          event,
          deletePrompt: remove,
        });
      } else return;
      e.preventDefault();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  });
  const eventEditor = editor && (
    <MonthEventEditor
      key={editor.key}
      calendars={editor.event ? calendars : creationCalendars}
      event={editor.event}
      copyOf={editor.copyOf}
      initialContent={editor.initialContent}
      day={editor.day}
      initialHour={editor.hour}
      duration={editor.duration}
      initialAllDay={editor.allDay}
      deletePrompt={editor.deletePrompt}
      onClose={() => setEditor(undefined)}
      onSaved={() => {
        refreshTasks();
        setEditor(undefined);
        mutate();
      }}
      onCopy={(event) =>
        setEditor({
          key: crypto.randomUUID(),
          day: editor.day,
          copyOf: event,
        })
      }
    />
  );
  if (homeTime)
    return (
      <>
        <HomeCalendar
          grid={grid}
          day={month}
          now={homeTime}
          onDay={setMonth}
          loading={!data && isLoading}
          error={!!error || !!data?.warnings?.length}
          retry={() => mutate()}
        />
        {eventEditor}
      </>
    );
  return (
    <section
      ref={section}
      aria-label={`Unified ${frequency.toLowerCase()} calendar`}
      data-rule-source="calendars"
      data-rule-item={JSON.stringify({
        eventId: editor?.event?.id,
        calendarKey: editor?.event?.calendarKey,
        connectionId: selectedCalendar?.connectionId,
        calendarId: selectedCalendar?.calendarId,
        etag: editor?.event?.etag,
        itemId: editor?.event
          ? `${editor.event.calendarKey}:${editor.event.id}`
          : undefined,
        title: editor?.event?.title?.slice(0, 2000),
        text: editor?.event?.description?.slice(0, 16_000),
        start:
          editor?.event?.start ??
          (agenda ?? editor?.day ?? month).toISOString(),
        end: editor?.event?.end,
      })}
      data-command-context={JSON.stringify({
        tab: "calendars",
        date: (agenda ?? editor?.day ?? month).toISOString(),
        eventId: editor?.event?.id ?? "",
      })}
      className={`${styles.workspace} bg-background`}
    >
      <div className={`${styles.toolbar} border-b`}>
        <h1 className={`${styles.period} font-semibold`} aria-live="polite">
          <span className="sr-only">Calendars </span>
          {calendarHeading(view, month, days)}
        </h1>
        <div className={styles.selection}>
          <ViewSwitcher
            label="Calendar view"
            options={calendarViews}
            value={view}
            onChange={setView}
          />
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Previous ${view}`}
          onClick={() => navigate(-1)}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Next ${view}`}
          onClick={() => navigate(1)}
        >
          <ChevronRight className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh calendars"
          disabled={isValidating}
          onClick={() => mutate()}
        >
          <RefreshCw
            className={`size-4 ${isValidating ? "animate-spin" : ""}`}
          />
        </Button>
        <Button
          variant="primaryPill"
          size="sm"
          className={styles.create}
          aria-label="New event"
          disabled={!creationCalendars.some((calendar) => calendar.writable)}
          onClick={() => newEvent(month)}
        >
          <Plus className="size-4" />
          <span className={styles.actionText}>New event</span>
        </Button>
      </div>
      <RuleDraftStrip
        domain="calendars"
        target="calendar"
        label="Review event"
        disabled={!!editor || !creationCalendars.some((c) => c.writable)}
        onUse={(draft) => {
          const day = new Date(draft.start ?? Date.now());
          setEditor({
            key: draft.id,
            day,
            hour: day.getHours() + day.getMinutes() / 60,
            duration: draft.duration,
            initialContent: {
              title: draft.title ?? "",
              description: draft.text,
            },
          });
        }}
      />
      {drag.failure && !agenda && (
        <WorkspaceAlert
          id={`calendar-edit:${drag.failure.input.requestId}`}
          title={`Could not save ${drag.failure.event.title || "calendar item"}`}
          description={drag.failure.message}
          action={<AlertRetry onClick={drag.retry} disabled={drag.busy} />}
        />
      )}
      <div className={styles.body}>
        <aside aria-label="Active calendars" className={styles.accounts}>
          <div className={styles.accountHeader}>
            <h2 className="text-sm font-medium">All accounts</h2>
            <button
              type="button"
              aria-expanded={showCalendars}
              aria-controls="visible-calendars"
              className="items-center gap-2 text-sm"
              onClick={() => setShowCalendars(!showCalendars)}
            >
              <ChevronDown
                className={`size-4 ${showCalendars ? "rotate-180" : ""}`}
              />
              {isLoading && !calendars.length
                ? "Loading calendars…"
                : `Calendars (${visible.length})`}
            </button>
            <Link
              href="/settings?section=calendars#calendar-settings"
              className="flex items-center text-xs text-muted-foreground underline"
            >
              Manage
            </Link>
          </div>
          <div
            id="visible-calendars"
            className={styles.accountList}
            data-expanded={showCalendars || (!isLoading && !visible.length)}
          >
            {isLoading && (
              <p role="status" className="text-sm text-muted-foreground">
                Loading calendars…
              </p>
            )}
            {visible.map((calendar) => (
              <div
                key={calendar.id}
                className="flex min-w-0 items-start gap-2 text-sm"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 size-2 shrink-0 rounded-full"
                  style={{
                    background: `hsl(${colors[calendar.id]} 82% 60%)`,
                  }}
                />
                <span className="min-w-0">
                  <span className="block truncate">{calendar.name}</span>
                  <span
                    className="block truncate text-xs text-muted-foreground"
                    title={calendar.accountEmail}
                  >
                    {calendar.accountEmail}
                  </span>
                  {!calendar.writable && (
                    <span className="text-[10px] text-muted-foreground">
                      Read-only
                    </span>
                  )}
                </span>
              </div>
            ))}
            {!isLoading && !error && !calendars.length && (
              <p className="text-sm text-muted-foreground">
                No calendars available. Add or reconnect calendars under User →
                Settings → Calendars.
              </p>
            )}
            {!isLoading && !!calendars.length && !visible.length && (
              <p className="text-xs text-muted-foreground">
                All calendars are archived. Restore them in User → Settings →
                Calendars.
              </p>
            )}
          </div>
        </aside>
        <div
          className="flex min-h-0 min-w-0 flex-1 flex-col"
          aria-busy={isLoading}
        >
          {error && (
            <WorkspaceAlert
              id="calendar-load"
              title="Could not load calendars"
              action={
                <AlertRetry onClick={() => mutate()} disabled={isValidating} />
              }
            />
          )}
          {data?.warnings?.map((warning) => (
            <WorkspaceAlert
              key={warning}
              id={`calendar-warning:${warning}`}
              variant="warning"
              title={warning}
              action={
                <AlertRetry onClick={() => mutate()} disabled={isValidating} />
              }
            />
          ))}
          {monthly && (
            <MonthCalendarGrid {...grid} month={month} calendars={calendars} />
          )}
          {view === "week" && <WeekCalendar {...grid} />}
          {view === "day" && <DailyCalendar grid={grid} date={month} />}
          {!isLoading && !error && !visibleEvents.length && (
            <p className="shrink-0 border-t p-2 text-center text-xs text-muted-foreground">
              {visible.length
                ? `No events in the selected calendars this ${view}.`
                : "Restore a calendar in User → Settings → Calendars to show its events."}
            </p>
          )}
        </div>
      </div>
      {eventEditor}
      {agenda && !editor && (
        <DayCalendarTimeline
          key={agenda.toISOString()}
          day={agenda}
          events={forDay(agenda)}
          calendars={visible}
          colors={colors}
          drag={drag}
          onClose={() => setAgenda(undefined)}
          onDay={(day) => {
            setAgenda(day);
            setMonth(day);
          }}
          onOpen={(event) => openEvent(event, agenda)}
          onNew={(hour) => newEvent(agenda, hour)}
        />
      )}
    </section>
  );
}

function DailyCalendar({
  grid,
  date,
}: {
  grid: CalendarGridProps;
  date: Date;
}) {
  const now = useMinuteClock();
  const day = startOfDay(date);
  return (
    <WeekCalendar key={day.getTime()} {...grid} days={[day]} clock={now} />
  );
}

function calendarHeading(view: CalendarView, date: Date, days: Date[]) {
  if (view === "day") return format(date, "EEE, MMM d, yyyy");
  if (view === "month") return format(date, "MMMM yyyy");
  const start = days[0];
  const end = days[6];
  const first = format(
    start,
    start.getFullYear() !== end.getFullYear() ? "MMM d, yyyy" : "MMM d",
  );
  const last = format(
    end,
    start.getMonth() === end.getMonth() ? "d, yyyy" : "MMM d, yyyy",
  );
  return `${first} – ${last}`;
}
