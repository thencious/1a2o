"use client";

import { calendarEventColor } from "./event-color";
import { useEffect, useRef, useState } from "react";
import { format, isToday } from "date-fns";
import {
  dayEventLayout,
  timelinePosition,
  timelineMinute,
} from "@/utils/calendar/day-layout";
import { EventLabels } from "./EventLabels";
import styles from "./calendar.module.css";
import type { MonthEvent } from "@/utils/calendar/month-types";
import type { useCalendarEventDrag } from "@/hooks/useCalendarEventDrag";

export type CalendarGridProps = {
  days: Date[];
  forDay: (day: Date) => MonthEvent[];
  colors: Record<string, number>;
  drag: ReturnType<typeof useCalendarEventDrag>;
  onDay: (day: Date) => void;
  onNew: (
    day: Date,
    hour?: number,
    duration?: number,
    allDay?: boolean,
  ) => void;
  onOpen: (event: MonthEvent, day: Date) => void;
  writable: boolean;
};

export function WeekCalendar({
  days,
  forDay,
  colors,
  drag,
  onDay,
  onNew,
  onOpen,
  writable,
  clock,
}: CalendarGridProps & { clock?: Date }) {
  const single = days.length === 1;
  const day = days[0];
  const [range, setRange] = useState<{
    day: number;
    start: number;
    end: number;
  }>();
  const [preview, setPreview] = useState<{
    day: number;
    event: MonthEvent;
    edge: "start" | "end";
    minute: number;
  }>();
  const scroll = useRef<HTMLDivElement | null>(null);
  const positioned = useRef(false);
  useEffect(() => {
    const el = scroll.current;
    if (!el || positioned.current) return;
    positioned.current = true;
    if (!single || !clock) {
      el.scrollTop = 480;
      return;
    }
    const timeline = el.querySelector<HTMLElement>("[data-calendar-timeline]");
    if (!timeline) return;
    const minute = isToday(day)
      ? clock.getHours() * 60 + clock.getMinutes()
      : (dayEventLayout(forDay(day), day)[0]?.start ?? 540);
    el.scrollTop =
      (timeline.offsetHeight * minute) / 1440 - el.clientHeight * 0.24;
  }, [single, clock, day, forDay]);
  const minuteAt = (y: number, bounds: DOMRect) =>
    Math.max(
      0,
      Math.min(1410, Math.floor(timelineMinute(y, bounds) / 30) * 30),
    );
  function eventButton(event: MonthEvent, day: Date) {
    const hue = colors[event.calendarKey] ?? 210;
    return (
      <button
        type="button"
        key={event.calendarKey + event.id}
        {...drag.eventProps(event, day, !event.allDay)}
        data-calendar-event-id={event.id}
        data-calendar-key={event.calendarKey}
        title={
          event.allDay
            ? event.title
            : `${format(new Date(event.start), "HH:mm")}–${format(new Date(event.end), "HH:mm")}  ${event.title}`
        }
        onClick={() => onOpen(event, day)}
        style={calendarEventColor(hue)}
        className={`${styles.weekEvent} block h-full w-full overflow-hidden rounded border-l-2 text-left`}
      >
        {!event.allDay && (
          <strong>{format(new Date(event.start), "HH:mm")} </strong>
        )}
        <span>
          {event.title}
          <EventLabels event={event} />
        </span>
      </button>
    );
  }
  const allDay = single ? forDay(day).filter((event) => event.allDay) : [];
  return (
    <>
      {!!allDay.length && (
        <div className={styles.allDayStrip} {...drag.dropProps(day)}>
          {allDay.map((event) => eventButton(event, day))}
        </div>
      )}
      <div
        className="min-h-0 flex-1 overflow-auto overscroll-contain"
        ref={scroll}
      >
        <div className={single ? styles.singleDay : styles.week}>
          {single ? null : (
            <>
              <div className="sticky top-0 z-20 contents">
                <span className="sticky top-0 z-20 border-b bg-background" />
                {days.map((day) => (
                  <button
                    type="button"
                    key={+day}
                    aria-label={format(day, "EEE d")}
                    className={`sticky top-0 z-20 border-b bg-background py-2 text-sm ${isToday(day) ? "font-bold underline" : ""}`}
                    onClick={() => onDay(day)}
                  >
                    <span className={styles.weekday}>{format(day, "EEE")}</span>{" "}
                    {format(day, "d")}
                  </button>
                ))}
              </div>
              <span className="border-b text-xs">All day</span>
              {days.map((day) => (
                <div
                  key={+day}
                  {...drag.dropProps(day)}
                  className="min-w-0 space-y-1 border-b border-l p-0.5 md:p-1"
                >
                  {forDay(day)
                    .filter((e) => e.allDay)
                    .map((e) => (
                      <div key={e.calendarKey + e.id}>
                        {eventButton(e, day)}
                      </div>
                    ))}
                  <button
                    type="button"
                    disabled={!writable}
                    aria-label={`New all-day event on ${format(day, "PP")}`}
                    className="w-full text-xs text-muted-foreground hover:bg-muted max-md:min-h-10"
                    onClick={() => onNew(day, 0, 60, true)}
                  >
                    +
                  </button>
                </div>
              ))}
            </>
          )}
          <div className={styles.hours}>
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="text-muted-foreground">
                {String(h).padStart(2, "0")}:00
              </div>
            ))}
          </div>
          {days.map((day) => (
            <div
              key={+day}
              data-calendar-timeline
              className={`${styles.halfHours} border-l`}
              {...drag.dropProps(day, (e) =>
                timelineMinute(
                  e.clientY,
                  e.currentTarget.getBoundingClientRect(),
                ),
              )}
            >
              {Array.from({ length: 48 }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={!writable}
                  data-slot={i}
                  data-day={+day}
                  aria-label={`Create event ${format(day, "EEE MMM d")} ${Math.floor(i / 2)}:${i % 2 ? "30" : "00"}`}
                  className={`block w-full border-t hover:bg-muted/50 focus-visible:bg-muted ${i % 2 ? "border-dashed border-border/40" : ""}`}
                  onClick={(e) => {
                    if (e.detail === 0) onNew(day, i / 2);
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || e.pointerType === "touch") return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setRange({ day: +day, start: i * 30, end: i * 30 });
                  }}
                  onPointerMove={(e) => {
                    if (
                      range?.day === +day &&
                      e.currentTarget.hasPointerCapture(e.pointerId)
                    )
                      setRange({
                        ...range,
                        end: minuteAt(
                          e.clientY,
                          e.currentTarget.parentElement!.getBoundingClientRect(),
                        ),
                      });
                  }}
                  onPointerCancel={() => setRange(undefined)}
                  onPointerUp={(e) => {
                    if (e.pointerType === "touch") {
                      onNew(day, i / 2);
                      return;
                    }
                    if (
                      !range ||
                      !e.currentTarget.hasPointerCapture(e.pointerId)
                    )
                      return;
                    const end = minuteAt(
                      e.clientY,
                      e.currentTarget.parentElement!.getBoundingClientRect(),
                    );
                    setRange(undefined);
                    onNew(
                      day,
                      Math.min(range.start, end) / 60,
                      end === range.start
                        ? 60
                        : Math.abs(end - range.start) + 30,
                    );
                  }}
                />
              ))}
              {range?.day === +day && (
                <div
                  className="pointer-events-none absolute inset-x-0 bg-primary/20"
                  style={{
                    top: timelinePosition(Math.min(range.start, range.end)),
                    height: timelinePosition(
                      Math.abs(range.start - range.end) + 30,
                    ),
                  }}
                />
              )}
              {drag.target?.date === format(day, "yyyy-MM-dd") &&
                drag.target.minute !== undefined && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-primary"
                    style={{ top: timelinePosition(drag.target.minute) }}
                  />
                )}
              {clock && isToday(day) && (
                <div
                  aria-hidden
                  className={styles.currentTime}
                  style={{
                    top: timelinePosition(
                      clock.getHours() * 60 + clock.getMinutes(),
                    ),
                  }}
                />
              )}
              {dayEventLayout(forDay(day), day).map((item) => {
                const active =
                  preview?.event.id === item.event.id &&
                  preview.event.calendarKey === item.event.calendarKey &&
                  preview.day === +day
                    ? preview
                    : undefined;
                const top =
                  active?.edge === "start" ? active.minute : item.start;
                const bottom =
                  active?.edge === "end" ? active.minute : item.end;
                return (
                  <div
                    key={item.event.calendarKey + item.event.id}
                    className="group absolute overflow-hidden pr-px"
                    style={{
                      top: timelinePosition(top),
                      height: timelinePosition(bottom - top),
                      minHeight: 16,
                      left: `${(100 * item.lane) / item.lanes}%`,
                      width: `${100 / item.lanes}%`,
                    }}
                  >
                    {eventButton(item.event, day)}
                    {drag.canResize(item.event) &&
                      (["start", "end"] as const).map((edge) => {
                        const instant = Date.parse(item.event[edge]);
                        const nextDay = new Date(day);
                        nextDay.setDate(nextDay.getDate() + 1);
                        if (
                          edge === "start" ? instant < +day : instant > +nextDay
                        )
                          return null;
                        const position = (node: HTMLElement, y: number) => {
                          const bounds = node
                            .closest("[data-calendar-timeline]")!
                            .getBoundingClientRect();
                          const minute =
                            Math.round(timelineMinute(y, bounds) / 15) * 15;
                          return edge === "start"
                            ? Math.max(
                                0,
                                Math.min(
                                  minute,
                                  Math.ceil(item.end / 15) * 15 - 15,
                                ),
                              )
                            : Math.min(
                                1440,
                                Math.max(
                                  minute,
                                  Math.floor(item.start / 15) * 15 + 15,
                                ),
                              );
                        };
                        return (
                          <div
                            key={edge}
                            data-resize-edge={edge}
                            title={
                              edge === "start"
                                ? "Drag to change start time"
                                : "Drag to change end time"
                            }
                            className={`absolute inset-x-0 z-10 h-[5px] cursor-ns-resize touch-none hover:bg-white/40 [@media(hover:none)]:hidden ${edge === "start" ? "top-0" : "bottom-0"}`}
                            onPointerDown={(e) => {
                              if (e.button !== 0) return;
                              e.preventDefault();
                              e.currentTarget.setPointerCapture(e.pointerId);
                            }}
                            onPointerMove={(e) => {
                              if (
                                e.currentTarget.hasPointerCapture(e.pointerId)
                              )
                                setPreview({
                                  day: +day,
                                  event: item.event,
                                  edge,
                                  minute: position(e.currentTarget, e.clientY),
                                });
                            }}
                            onLostPointerCapture={() => setPreview(undefined)}
                            onPointerUp={(e) => {
                              if (
                                !active ||
                                !e.currentTarget.hasPointerCapture(e.pointerId)
                              )
                                return;
                              const time = new Date(day);
                              time.setHours(
                                0,
                                position(e.currentTarget, e.clientY),
                                0,
                                0,
                              );
                              setPreview(undefined);
                              drag.resize(item.event, edge, time);
                            }}
                          />
                        );
                      })}
                    {active && (
                      <span className="pointer-events-none absolute right-1 top-1 rounded bg-background px-1 text-xs">
                        {String(Math.floor(active.minute / 60)).padStart(
                          2,
                          "0",
                        )}
                        :{String(active.minute % 60).padStart(2, "0")}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
