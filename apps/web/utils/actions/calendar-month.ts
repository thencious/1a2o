"use server";

import { actionClientUser } from "./safe-action";
import {
  calendarEventTarget,
  saveMonthEventBody,
} from "./calendar-month.validation";
import { deleteMonthEvent } from "@/utils/calendar/month-service";

import { saveCalendarAndLinkedTasks } from "@/utils/todo/calendar-service";

export const saveMonthEventAction = actionClientUser
  .metadata({ name: "saveCalendarMonthEvent" })
  .inputSchema(saveMonthEventBody)
  .action(async ({ ctx: { userId, logger }, parsedInput }) =>
    saveCalendarAndLinkedTasks(userId, parsedInput, logger),
  );

export const deleteMonthEventAction = actionClientUser
  .metadata({ name: "deleteCalendarMonthEvent" })
  .inputSchema(calendarEventTarget)
  .action(async ({ ctx: { userId, logger }, parsedInput }) =>
    deleteMonthEvent(userId, parsedInput, logger),
  );
