"use client";

import { calendarEventColor } from "./event-color";
import { EventLabels } from "./EventLabels";
import { useCallback, useState } from "react";
import { format, isSameMonth, isToday } from "date-fns";
import { Plus } from "lucide-react";
import type { MonthCalendar, MonthEvent } from "@/utils/calendar/month-types";
import type { CalendarGridProps } from "./WeekCalendar";
import styles from "./calendar.module.css";

// Every week has the same height. Measure the free space between one date
// and its footer, so resizes and changes in week count need one observer.
function useEventCapacity() {
  const [capacity, setCapacity] = useState(3);
  const measure = useCallback((slot: HTMLDivElement | null) => {
    if (!slot) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry.contentRect.height) return;
      const row = Number.parseFloat(getComputedStyle(slot).gridAutoRows);
      if (row > 0) setCapacity(Math.floor(entry.contentRect.height / row));
    });
    observer.observe(slot);
    return () => observer.disconnect();
  }, []);
  return { capacity, measure };
}

export function MonthCalendarGrid({
  month,
  days,
  forDay,
  colors,
  drag,
  calendars,
  onDay,
  onOpen,
  onNew,
  writable,
}: CalendarGridProps & { month: Date; calendars: MonthCalendar[] }) {
  const { capacity, measure } = useEventCapacity();
  const accounts = new Map(
    calendars.map((calendar) => [calendar.id, calendar]),
  );
  function chip(event: MonthEvent, day: Date) {
    const calendar = accounts.get(event.calendarKey);
    const hue = colors[event.calendarKey] ?? 210;
    const props = drag.eventProps(event, day);
    return (
      <button
        key={`${event.calendarKey}:${event.id}`}
        type="button"
        {...props}
        data-calendar-key={event.calendarKey}
        data-calendar-event-id={event.id}
        title={`${event.title}\n${calendar?.name} · ${calendar?.accountEmail}`}
        onClick={() => onOpen(event, day)}
        className={`w-full truncate rounded border-l-[3px] px-1 text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 ${props.draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
        style={calendarEventColor(hue)}
      >
        <span className="mr-1 opacity-75">
          {event.allDay ? "All day" : format(new Date(event.start), "HH:mm")}
        </span>
        {event.title}
        <EventLabels event={event} />
      </button>
    );
  }
  return (
    <>
      <div className="grid shrink-0 grid-cols-7 border-b text-center text-xs text-muted-foreground">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => (
          <div key={name} className="py-2">
            {name}
          </div>
        ))}
      </div>
      <div className={styles.days}>
        {days.map((day, index) => {
          const items = forDay(day);
          const date = format(day, "yyyy-MM-dd");
          const label = format(day, "MMMM d, yyyy");
          const target = drag.target?.date === date ? drag.target : undefined;
          const current = isSameMonth(day, month);
          const extra = items.length - capacity;
          return (
            <div
              role="group"
              key={date}
              {...drag.dropProps(day)}
              data-calendar-day={date}
              aria-label={format(day, "EEEE, MMMM d, yyyy")}
              className={`${styles.cell} ${current ? "" : "bg-muted/20"} ${target ? "bg-muted/60 outline outline-2 -outline-offset-2 outline-muted-foreground" : ""}`}
            >
              {target && (
                <span className="pointer-events-none absolute right-1 top-1 z-10 rounded bg-background px-1 text-[10px] text-muted-foreground">
                  {target.blocked
                    ? "Read-only · Hold Alt to copy"
                    : target.copy
                      ? "Copy here"
                      : "Move here"}
                </span>
              )}
              <button
                type="button"
                aria-label={`Open day ${label}`}
                aria-description={`${items.length} ${items.length === 1 ? "event" : "events"}`}
                onClick={() => onDay(day)}
                className={styles.date}
              >
                <span
                  className={`grid place-items-center rounded-full ${isToday(day) ? "bg-foreground text-background" : current ? "text-foreground hover:bg-muted" : "text-muted-foreground"}`}
                >
                  {format(day, "d")}
                </span>
                <span aria-hidden="true" className={styles.dots}>
                  {items.slice(0, 3).map((item) => (
                    <span
                      key={`${item.calendarKey}:${item.id}`}
                      className="size-1.5 rounded-full"
                      style={{
                        backgroundColor: `hsl(${colors[item.calendarKey] ?? 210} 82% 60%)`,
                      }}
                    />
                  ))}
                  {items.length > 3 && <span className="text-[10px]">+</span>}
                </span>
              </button>
              <div
                className={styles.events}
                ref={index === 0 ? measure : undefined}
              >
                {items.slice(0, capacity).map((event) => chip(event, day))}
              </div>
              <div className={styles.footer}>
                {extra > 0 && (
                  <button
                    type="button"
                    onClick={() => onDay(day)}
                    className="min-w-0 truncate px-1 text-xs text-muted-foreground hover:underline"
                  >
                    +{extra} more
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`New event on ${label}`}
                  disabled={!writable}
                  onClick={() => onNew(day)}
                  className="ml-auto flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
