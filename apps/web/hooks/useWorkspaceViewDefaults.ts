"use client";

import { useLocalStorage } from "usehooks-ts";

export type AgentEditor = "cli" | "chat";
type CalendarView = "month" | "week";

export function useDefaultAgentEditor() {
  return useLocalStorage<AgentEditor>("1a2o.default-agent-editor", "cli", {
    initializeWithValue: false,
  });
}

export function useDefaultCalendarView() {
  return useLocalStorage<CalendarView>("1a2o.default-calendar-view", "month", {
    initializeWithValue: false,
  });
}
