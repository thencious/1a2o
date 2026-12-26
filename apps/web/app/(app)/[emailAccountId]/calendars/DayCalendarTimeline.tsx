"use client";

import { calendarEventColor } from "./event-color";
import { format, addDays } from "date-fns";
import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  dayEventLayout,
  timelinePosition,
  timelineMinute,
} from "@/utils/calendar/day-layout";
import { EventLabels } from "./EventLabels";
import styles from "./calendar.module.css";
import type { MonthCalendar, MonthEvent } from "@/utils/calendar/month-types";
import type { useCalendarEventDrag } from "@/hooks/useCalendarEventDrag";

export function DayCalendarTimeline({
  day,
  events,
  calendars,
  colors,
  onClose,
  onDay,
  onOpen,
  onNew,
  drag,
}: {
  day: Date;
  events: MonthEvent[];
  calendars: MonthCalendar[];
  colors: Record<string, number>;
  onClose: () => void;
  onDay: (day: Date) => void;
  onOpen: (event: MonthEvent) => void;
  onNew: (hour: number) => void;
  drag: ReturnType<typeof useCalendarEventDrag>;
}) {
  const writable = calendars.some((calendar) => calendar.writable);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 480;
  }, []);
  const eventButton = (event: MonthEvent) => {
    const calendar = calendars.find((item) => item.id === event.calendarKey);
    const hue = colors[event.calendarKey] ?? 210;
    return (
      <button
        type="button"
        {...drag.eventProps(event, day, !event.allDay)}
        data-calendar-event-id={event.id}
        onClick={() => onOpen(event)}
        className={`h-full w-full overflow-hidden rounded border-l-2 px-2 py-1 text-left text-xs focus-visible:ring-2 focus-visible:ring-ring ${drag.eventProps(event, day).draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
        style={calendarEventColor(hue)}
      >
        <span className="block font-medium">
          {event.title}
          <EventLabels event={event} />
        </span>
        {!event.allDay && (
          <span className="block opacity-80">
            {format(new Date(event.start), "HH:mm")}–
            {format(new Date(event.end), "HH:mm")}
          </span>
        )}
        <span className="block truncate opacity-70">{calendar?.name}</span>
      </button>
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex h-[calc(100dvh-1.5rem)] max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-6xl flex-col gap-3 p-3 sm:p-5 md:w-[calc(100vw-2rem)]">
        <div className="flex items-center gap-1 pr-8 sm:gap-2 sm:pr-6">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous day"
            onClick={() => onDay(addDays(day, -1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <DialogTitle className="min-w-0 flex-1 max-sm:text-sm">
            <span className="hidden sm:inline">
              {format(day, "EEEE, MMMM d, yyyy")}
            </span>
            <span className="sm:hidden">{format(day, "EEE, MMM d")}</span>
          </DialogTitle>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next day"
            onClick={() => onDay(addDays(day, 1))}
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            variant="primaryPill"
            size="sm"
            aria-label="New event"
            className="max-sm:size-10 max-sm:p-0"
            disabled={!writable}
            onClick={() => onNew(9)}
          >
            <Plus className="size-4 sm:mr-1" />
            <span className="hidden sm:inline">New event</span>
          </Button>
        </div>
        <DialogDescription className="sr-only">
          Calendar day timeline.
        </DialogDescription>
        {drag.failure && (
          <p
            role="alert"
            className="absolute bottom-3 left-1/2 z-10 max-h-[40dvh] w-max max-w-[calc(100%-2rem)] -translate-x-1/2 overflow-y-auto rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg"
          >
            {drag.failure.message}{" "}
            <button
              type="button"
              className="underline"
              disabled={drag.busy}
              onClick={drag.retry}
            >
              Retry
            </button>
          </p>
        )}
        <div
          role="region"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
          aria-label="Day timeline"
          ref={scrollRef}
        >
          <div
            className="flex shrink-0 gap-2 border-b p-2"
            {...drag.dropProps(day)}
          >
            <span className="w-12 shrink-0 text-xs text-muted-foreground">
              All day
            </span>
            <div className="grid min-w-0 flex-1 gap-1">
              {events
                .filter((event) => event.allDay)
                .map((event) => (
                  <div key={`${event.calendarKey}:${event.id}`}>
                    {eventButton(event)}
                  </div>
                ))}
            </div>
          </div>
          <div
            className={`${styles.hours} ${styles.dayTimeline}`}
            data-calendar-timeline
            {...drag.dropProps(day, (event) =>
              timelineMinute(
                event.clientY,
                event.currentTarget.getBoundingClientRect(),
              ),
            )}
          >
            {drag.target?.date === format(day, "yyyy-MM-dd") &&
              drag.target.minute !== undefined && (
                <div
                  className="pointer-events-none absolute left-14 right-0 z-20 border-t-2 border-muted-foreground"
                  style={{ top: timelinePosition(drag.target.minute) }}
                >
                  <span className="rounded bg-background px-1 text-xs">
                    {drag.target.blocked
                      ? "Read-only · Hold Alt to copy"
                      : drag.target.copy
                        ? "Copy"
                        : "Move"}{" "}
                    ·{" "}
                    {String(Math.floor(drag.target.minute / 60)).padStart(
                      2,
                      "0",
                    )}
                    :{String(drag.target.minute % 60).padStart(2, "0")}
                  </span>
                </div>
              )}
            {Array.from({ length: 24 }, (_, hour) => (
              <div key={hour} className="relative border-t">
                <span className="absolute left-0 top-1 w-12 text-center text-xs text-muted-foreground">
                  {String(hour).padStart(2, "0")}:00
                </span>
                <button
                  type="button"
                  disabled={!writable}
                  aria-label={`New event at ${String(hour).padStart(2, "0")}:00`}
                  onClick={() => onNew(hour)}
                  className="absolute inset-y-0 left-14 right-0 hover:bg-muted/40 focus-visible:bg-muted/40"
                />
              </div>
            ))}
            {dayEventLayout(events, day).map((item) => (
              <div
                key={`${item.event.calendarKey}:${item.event.id}`}
                className="absolute z-10 pr-1"
                style={{
                  top: timelinePosition(item.start),
                  height: timelinePosition(item.end - item.start),
                  minHeight: 24,
                  left: `calc(56px + (100% - 56px) * ${item.lane / item.lanes})`,
                  width: `calc((100% - 56px) / ${item.lanes})`,
                }}
              >
                {eventButton(item.event)}
              </div>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
