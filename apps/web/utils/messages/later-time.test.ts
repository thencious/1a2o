import { expect, it } from "vitest";
import {
  compactLocalTime,
  getLaterSelection,
  scheduledRowTime,
} from "./later-time";
const selection = {
  mode: "delay" as const,
  day: "",
  clock: "",
  year: null,
  hours: "1",
  minutes: "30",
};
it("treats delays as elapsed time through a clock change", () => {
  const now = new Date("2026-11-01T08:30:00Z");
  const choice = getLaterSelection(selection, "America/Los_Angeles", now);
  expect(choice.when).toEqual({ delayMinutes: 90 });
  expect(choice.at.toISOString()).toBe("2026-11-01T10:00:00.000Z");
  expect(() =>
    getLaterSelection({ ...selection, hours: "0", minutes: "0" }, "UTC", now),
  ).toThrow();
});

it("uses the scheduled timezone to choose today, tomorrow, weekday, or month/day", () => {
  const timezone = "America/Los_Angeles";
  const now = new Date("2026-11-02T04:00:00Z");
  expect(scheduledRowTime("2026-11-02T06:00:00Z", timezone, now).date).toBe("");
  expect(scheduledRowTime("2026-11-02T19:00:00Z", timezone, now).date).toBe(
    "Tomorrow",
  );
  expect(scheduledRowTime("2026-11-07T19:00:00Z", timezone, now).date).toBe(
    "Sat",
  );
  expect(scheduledRowTime("2026-11-08T19:00:00Z", timezone, now).date).toBe(
    "11 08",
  );
});
it("handles New Year, explicit picker years and invalid manual dates", () => {
  const local = new Date(2026, 11, 31, 12);
  expect(compactLocalTime("0101", "0905", null, local)).toBe(
    "2027-01-01T09:05",
  );
  expect(compactLocalTime("0101", "0905", 2028, local)).toBe(
    "2028-01-01T09:05",
  );
  expect(() =>
    getLaterSelection(
      { ...selection, mode: "date", day: "0230", clock: "0905" },
      "UTC",
      local,
    ),
  ).toThrow();
});
