"use client";

import { useLocalStorage } from "usehooks-ts";

export type AgentEditor = "cli" | "chat";
export const monthView = {
  value: "month",
  label: "Month",
  shortcut: "M",
  frequency: "Monthly",
} as const;
export const calendarViews = [
  { value: "day", label: "Day", shortcut: "D", frequency: "Daily" },
  { value: "week", label: "Week", shortcut: "W", frequency: "Weekly" },
  monthView,
] as const;
export type CalendarView = (typeof calendarViews)[number]["value"];

export function useDefaultAgentEditor() {
  return useLocalStorage<AgentEditor>("1a2o.default-agent-editor", "cli", {
    initializeWithValue: false,
  });
}

export function useDefaultCalendarView() {
  return useLocalStorage<CalendarView>(
    "1a2o.default-calendar-view",
    monthView.value,
    {
      initializeWithValue: false,
    },
  );
}
