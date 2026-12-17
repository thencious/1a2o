import "server-only";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { runInSequence } from "@/utils/storage/files.mjs";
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
import { defaultTaskRules, type TaskRule } from "./task-rules";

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
  const [state, { policies }] = await Promise.all([
    readIntegration(userId),
    getRuleBook(userId, "tasks"),
  ]);
  return policies ? { ...state, ...policies } : state;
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
        "Task rules changed in another window. Reload before saving.",
      );
    return { taskRules: input.rules, rulesRevision: revision };
  };
  if (!workflows && !ownsWorkspace(userId)) {
    await updateTodoIntegration(userId, async (state) => {
      Object.assign(state, replace(state.rulesRevision));
    });
    return { revision, saved: true };
  }
  const config = await updateRuleBook(
    userId,
    "tasks",
    workflows,
    async ({ policies }) => ({
      policies: replace(
        (policies ?? (await readIntegration(userId))).rulesRevision,
      ),
    }),
  );
  return { revision, saved: true, config };
}

async function readIntegration(userId: string): Promise<TodoIntegration> {
  const initial: TodoIntegration = {
    taskRules: defaultTaskRules(),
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
    const checkpoint = () => writeEncryptedJson(path, state);
    const result = await change(state, checkpoint);
    await checkpoint();
    return result;
  });
}
