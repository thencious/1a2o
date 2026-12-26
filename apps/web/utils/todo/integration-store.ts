import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { runInSequence } from "@/utils/storage/files.mjs";
import {
  analysisInstruction,
  analysisOption,
} from "@/utils/automation/task-workflows";
import { randomUUID } from "node:crypto";
import { assertTodoOwner } from "./storage";
import { SafeError } from "@/utils/error";
import {
  getRuleBook,
  ownsWorkspace,
  updateRuleBook,
  type WorkflowUpdate,
} from "@/utils/automation/workspace-store";
import type { CalendarPrompt } from "./calendar-types";
import { defaultTaskPreferences, type TaskRule } from "./task-rules";

export type CalendarTarget = { connectionId: string; calendarId: string };
export type TodoIntegration = {
  taskRules: TaskRule[];
  rulesRevision: string;
  defaultCalendar: CalendarTarget | null;
  calendarMode?: "default" | "ask" | "off";
  taskCalendars?: Record<string, CalendarTarget>;
  ntfyTopic: string;
  ntfyToken: string;
  timezone: string;
  taskUrl: string;
  links: Record<
    string,
    {
      hash: string;
      eventId: string;
      target: CalendarTarget;
      start: string;
      allDay?: boolean;
    }
  >;
  requests: Record<string, string>;
  dismissed: Record<string, string>;
  pending: Record<string, CalendarPrompt>;
  reminders: Record<
    string,
    {
      topic: string;
      token?: string;
      at: number;
      signature: string;
      state: "queued" | "delivered";
    }
  >;
  ntfyStatus: {
    checkedAt: number;
    queued: number;
    waiting: number;
    errors: string[];
  };
};
function file(userId: string) {
  assertTodoOwner(userId);
  return userDataFile("todo", userId, "-integration");
}
export async function getTodoIntegration(
  userId: string,
): Promise<TodoIntegration> {
  if (!ownsWorkspace(userId)) return readIntegration(userId);
  const [state, book] = await Promise.all([
    readIntegration(userId),
    getRuleBook(userId, "tasks"),
  ]);
  return {
    ...state,
    rulesRevision: book.revision,
    taskRules: book.rules.flatMap((rule) => analysisOption(rule) ?? []),
  };
}

export async function saveTaskRules(
  userId: string,
  input: { revision: string; rules: TaskRule[] },
  workflows?: WorkflowUpdate,
) {
  const revision = randomUUID();
  const replace = (current: string) => {
    if (input.revision !== current)
      throw new SafeError(
        "Task automations changed in another window. Reload before saving.",
      );
    return { taskRules: input.rules, rulesRevision: revision };
  };
  if (!workflows && !ownsWorkspace(userId)) {
    await updateTodoIntegration(userId, async (state) => {
      Object.assign(state, replace(state.rulesRevision));
    });
    return { revision, saved: true };
  }
  const book = await getRuleBook(userId, "tasks");
  replace(book.revision);
  if (workflows && workflows.revision !== book.revision)
    throw new SafeError(
      "Automations changed in another window. Reload before saving.",
    );
  const entries = new Map(
    input.rules.map((r) => [r.id, analysisInstruction(r)]),
  );
  const rules = (workflows?.rules ?? book.rules).flatMap((rule) => {
    if (!analysisOption(rule)) return [rule];
    const next = entries.get(rule.id);
    entries.delete(rule.id);
    return next ? [next] : [];
  });
  const config = await updateRuleBook(userId, "tasks", {
    enabled: workflows?.enabled ?? book.enabled,
    domain: "tasks",
    revision: book.revision,
    rules: [...rules, ...entries.values()],
  });
  return { revision: config.revision, saved: true, config };
}

async function readIntegration(userId: string): Promise<TodoIntegration> {
  const initial: TodoIntegration = {
    taskRules: defaultTaskPreferences(),
    rulesRevision: "initial",
    defaultCalendar: null,
    ntfyTopic: "",
    ntfyToken: "",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    taskUrl: "",
    links: {},
    requests: {},
    dismissed: {},
    pending: {},
    reminders: {},
    ntfyStatus: { checkedAt: 0, queued: 0, waiting: 0, errors: [] },
  };
  const saved = await readEncryptedJson<Partial<TodoIntegration>>(
    file(userId),
    { allowLegacy: true },
  );
  return { ...initial, ...saved };
}
export async function updateTodoIntegration<T>(
  userId: string,
  change: (
    state: TodoIntegration,
    checkpoint: () => Promise<void>,
  ) => Promise<T>,
) {
  const path = file(userId);
  return runInSequence(path, async () => {
    const state = await getTodoIntegration(userId);
    const checkpoint = () => {
      if (!ownsWorkspace(userId)) return writeEncryptedJson(path, state);
      const { taskRules, rulesRevision, ...preferences } = state;
      return writeEncryptedJson(path, preferences);
    };
    const result = await change(state, checkpoint);
    await checkpoint();
    return result;
  });
}
