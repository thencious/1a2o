"use client";

import { useEffect, useRef, useState } from "react";
import { format, isToday } from "date-fns";
import { dayEventLayout } from "@/utils/calendar/day-layout";
import type { MonthEvent } from "@/utils/calendar/month-types";
import type { useCalendarEventDrag } from "@/hooks/useCalendarEventDrag";

export function WeekCalendar({
  days,
  forDay,
  colors,
  drag,
  onDay,
  onNew,
  onOpen,
  writable,
}: {
  days: Date[];
  forDay: (day: Date) => MonthEvent[];
  colors: Record<string, number>;
  drag: ReturnType<typeof useCalendarEventDrag>;
  onDay: (day: Date) => void;
  onNew: (day: Date, hour: number, duration?: number, allDay?: boolean) => void;
  onOpen: (event: MonthEvent, day: Date) => void;
  writable: boolean;
}) {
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
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 480;
  }, []);
  const minuteAt = (y: number, bounds: DOMRect) =>
    Math.max(0, Math.min(1410, Math.floor((y - bounds.top) / 30) * 30));
  function eventButton(event: MonthEvent, day: Date) {
    const hue = colors[event.calendarKey] ?? 210;
    return (
      <button
        type="button"
        key={event.calendarKey + event.id}
        {...drag.eventProps(event, day, !event.allDay)}
        data-calendar-event-id={event.id}
        data-calendar-key={event.calendarKey}
        title={event.title}
        onClick={() => onOpen(event, day)}
        style={{
          backgroundColor: `hsl(${hue} 40% 19%)`,
          borderColor: `hsl(${hue} 82% 60%)`,
          color: `hsl(${hue} 65% 85%)`,
        }}
        className="block h-full w-full overflow-hidden rounded border-l-2 px-1 text-left text-xs"
      >
        {!event.allDay && (
          <strong>{format(new Date(event.start), "HH:mm")} </strong>
        )}
        {event.title}
      </button>
    );
  }
  return (
    <div className="max-h-[72vh] overflow-auto" ref={scroll}>
      <div className="grid min-w-[680px] grid-cols-[3rem_repeat(7,minmax(0,1fr))]">
        <div className="sticky top-0 z-20 contents">
          <span className="sticky top-0 z-20 border-b bg-background" />
          {days.map((day) => (
            <button
              key={+day}
              className={`sticky top-0 z-20 border-b bg-background py-2 text-sm ${isToday(day) ? "font-bold underline" : ""}`}
              onClick={() => onDay(day)}
            >
              {format(day, "EEE d")}
            </button>
          ))}
        </div>
        <span className="border-b text-xs">All day</span>
        {days.map((day) => (
          <div
            key={+day}
            {...drag.dropProps(day)}
            className="space-y-1 border-b border-l p-1"
          >
            {forDay(day)
              .filter((e) => e.allDay)
              .map((e) => (
                <div key={e.calendarKey + e.id}>{eventButton(e, day)}</div>
              ))}
            <button
              disabled={!writable}
              aria-label={`New all-day event on ${format(day, "PP")}`}
              className="w-full text-xs text-muted-foreground hover:bg-muted"
              onClick={() => onNew(day, 0, 60, true)}
            >
              +
            </button>
          </div>
        ))}
        <div>
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="h-[60px] text-xs text-muted-foreground">
              {String(h).padStart(2, "0")}:00
            </div>
          ))}
        </div>
        {days.map((day) => (
          <div
            key={+day}
            data-calendar-timeline
            className="relative h-[1440px] border-l"
            {...drag.dropProps(
              day,
              (e) => e.clientY - e.currentTarget.getBoundingClientRect().top,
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
                className={`block h-[30px] w-full border-t hover:bg-muted/50 focus-visible:bg-muted ${i % 2 ? "border-dashed border-border/40" : ""}`}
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
                  if (!range || !e.currentTarget.hasPointerCapture(e.pointerId))
                    return;
                  const end = minuteAt(
                    e.clientY,
                    e.currentTarget.parentElement!.getBoundingClientRect(),
                  );
                  setRange(undefined);
                  onNew(
                    day,
                    Math.min(range.start, end) / 60,
                    end === range.start ? 60 : Math.abs(end - range.start) + 30,
                  );
                }}
              />
            ))}
            {range?.day === +day && (
              <div
                className="pointer-events-none absolute inset-x-0 bg-primary/20"
                style={{
                  top: Math.min(range.start, range.end),
                  height: Math.abs(range.start - range.end) + 30,
                }}
              />
            )}
            {drag.target?.date === format(day, "yyyy-MM-dd") &&
              drag.target.minute !== undefined && (
                <div
                  className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-primary"
                  style={{ top: drag.target.minute }}
                />
              )}
            {dayEventLayout(forDay(day), day).map((item) => {
              const active =
                preview?.event.id === item.event.id &&
                preview.event.calendarKey === item.event.calendarKey &&
                preview.day === +day
                  ? preview
                  : undefined;
              const top = active?.edge === "start" ? active.minute : item.start;
              const bottom = active?.edge === "end" ? active.minute : item.end;
              return (
                <div
                  key={item.event.calendarKey + item.event.id}
                  className="group absolute overflow-hidden pr-px"
                  style={{
                    top,
                    height: Math.max(16, bottom - top),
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
                          Math.round(
                            ((y - bounds.top) * 1440) / bounds.height / 15,
                          ) * 15;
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
                          className={`absolute inset-x-0 z-10 h-[5px] cursor-ns-resize touch-none hover:bg-white/40 ${edge === "start" ? "top-0" : "bottom-0"}`}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.preventDefault();
                            e.currentTarget.setPointerCapture(e.pointerId);
                          }}
                          onPointerMove={(e) => {
                            if (e.currentTarget.hasPointerCapture(e.pointerId))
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
                      {String(Math.floor(active.minute / 60)).padStart(2, "0")}:
                      {String(active.minute % 60).padStart(2, "0")}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
