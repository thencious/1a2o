import { describe, expect, it } from "vitest";
import { dayEventLayout, timelinePosition, timelineMinute } from "./day-layout";
import type { MonthEvent } from "./month-types";
const day = new Date(2026, 9, 30);
function event(id: string, startHour: number, endHour: number): MonthEvent {
  return {
    id,
    calendarKey: "work",
    title: id,
    description: "",
    location: "",
    start: new Date(2026, 9, 30, startHour).toISOString(),
    end: new Date(2026, 9, 30, endHour).toISOString(),
    allDay: false,
    guests: [],
    etag: "1",
    editable: true,
    recurring: false,
    descriptionLocked: false,
  };
}
describe("day timeline layout", () => {
  it("maps event offsets and pointer positions to the same time at different heights", () => {
    for (const height of [1440, 1771.5, 2100]) {
      const box = { top: -347.75, height };
      for (const minute of [0, 15, 480, 615, 720, 1439, 1440]) {
        const y =
          box.top +
          (Number.parseFloat(timelinePosition(minute)) * height) / 100;
        expect(timelineMinute(y, box)).toBeCloseTo(minute);
      }
    }
  });
  it("gives overlapping events separate lanes and reuses lanes after an event ends", () => {
    const items = dayEventLayout(
      [
        event("a", 9, 11),
        event("b", 10, 12),
        event("c", 11, 12),
        event("d", 13, 14),
      ],
      day,
    );
    expect(
      items.map((item) => [item.start, item.end, item.lane, item.lanes]),
    ).toEqual([
      [540, 660, 0, 2],
      [600, 720, 1, 2],
      [660, 720, 0, 2],
      [780, 840, 0, 1],
    ]);
  });
  it("clips overnight events to the day and keeps all-day events out of the hour grid", () => {
    const overnight = event("night", -2, 2),
      late = event("late", 23, 26),
      allDay = { ...event("all", 0, 24), allDay: true };
    expect(
      dayEventLayout([overnight, late, allDay], day).map((item) => [
        item.start,
        item.end,
      ]),
    ).toEqual([
      [0, 120],
      [1380, 1440],
    ]);
  });
});
