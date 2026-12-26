"use server";
import {
  confirmTaskTitle,
  taskReadyForCalendar,
} from "@/utils/automation/task-events";
import { z } from "zod";
import { taskRuleList } from "@/utils/todo/task-rules";
import { saveTaskRules } from "@/utils/todo/integration-store";
import { actionClientUser } from "./safe-action";
import { saveTodo, analyzeTodo } from "./todo.validation";
import { getTodoState, saveTodoState } from "@/utils/todo/storage";
import { setTaskCompletion } from "@/utils/todo/priorities";
import { SafeError } from "@/utils/error";
import { requestTodoAnalysis } from "@/utils/todo/ai";
import {
  getTodoPreferences,
  saveTodoPreferences,
} from "@/utils/todo/preferences";
import { syncFromTaskRule } from "@/utils/automation/task-conflicts";
import { syncTodoCalendar } from "@/utils/todo/calendar-service";
import { runTodoReminders } from "@/utils/todo/reminders";
import {
  todoPreferences,
  todoCalendarTask,
  todoCalendarChoice,
  confirmedTitle,
} from "./todo.validation";

export const saveTodoAction = actionClientUser
  .metadata({ name: "saveTodo" })
  .inputSchema(saveTodo)
  .action(async ({ ctx: { userId }, parsedInput }) =>
    saveTodoState(userId, parsedInput.revision, parsedInput.tasks),
  );
export const setTaskCompletionAction = actionClientUser
  .metadata({ name: "setTaskCompletion" })
  .inputSchema(
    z.object({
      id: z.string().min(1).max(250),
      createdAt: z.number().finite(),
      done: z.boolean(),
    }),
  )
  .action(async ({ ctx: { userId }, parsedInput }) => {
    const { revision, tasks } = await getTodoState(userId);
    const task = tasks.find(
      (t) => t.id === parsedInput.id && t.createdAt === parsedInput.createdAt,
    );
    if (!task) throw new SafeError("This task changed. Refresh and try again.");
    if (!!task.completedAt === parsedInput.done) return { revision };
    return saveTodoState(
      userId,
      revision,
      setTaskCompletion(tasks, task.id, parsedInput.done, Date.now()),
    );
  });

export const confirmTaskTitleAction = actionClientUser
  .metadata({ name: "confirmTaskTitle" })
  .inputSchema(confirmedTitle)
  .action(({ ctx: { userId, logger }, parsedInput }) =>
    confirmTaskTitle(
      userId,
      parsedInput.taskId,
      parsedInput.confirmedAt,
      logger,
      parsedInput.allowAnalysis,
      parsedInput.updateRequest,
    ),
  );
export const analyzeTodoAction = actionClientUser
  .metadata({ name: "analyzeTodo" })
  .inputSchema(analyzeTodo)
  .action(async ({ ctx: { userId }, parsedInput }) =>
    requestTodoAnalysis(userId, parsedInput.request),
  );
export const getTodoPreferencesAction = actionClientUser
  .metadata({ name: "getTodoPreferences" })
  .action(async ({ ctx: { userId } }) => getTodoPreferences(userId));
export const saveTodoPreferencesAction = actionClientUser
  .metadata({ name: "saveTodoPreferences" })
  .inputSchema(todoPreferences)
  .action(async ({ ctx: { userId, logger }, parsedInput }) =>
    saveTodoPreferences(userId, parsedInput, logger),
  );
export const syncTodoCalendarAction = actionClientUser
  .metadata({ name: "syncTodoCalendar" })
  .inputSchema(todoCalendarTask)
  .action(async ({ ctx: { userId, logger }, parsedInput }) =>
    parsedInput.target
      ? syncFromTaskRule(
          userId,
          parsedInput.taskId,
          logger,
          undefined,
          parsedInput.target,
        )
      : taskReadyForCalendar(userId, parsedInput.taskId, logger),
  );
export const resolveTodoCalendarAction = actionClientUser
  .metadata({ name: "resolveTodoCalendar" })
  .inputSchema(todoCalendarChoice)
  .action(async ({ ctx: { userId, logger }, parsedInput }) =>
    syncTodoCalendar(userId, parsedInput.taskId, logger, parsedInput),
  );
export const runTodoRemindersAction = actionClientUser
  .metadata({ name: "runTodoReminders" })
  .action(async ({ ctx: { userId } }) => runTodoReminders(userId));
export const saveTaskRulesAction = actionClientUser
  .metadata({ name: "saveTaskRules" })
  .inputSchema(z.object({ revision: z.string(), rules: taskRuleList }))
  .action(async ({ ctx: { userId }, parsedInput }) =>
    saveTaskRules(userId, parsedInput),
  );
