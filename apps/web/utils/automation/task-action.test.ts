import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTestLogger } from "@/__tests__/helpers";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
import { taskPolicy, defaultTaskPreferences } from "@/utils/todo/task-rules";
import { signalTask } from "@/utils/todo/task-signals";
vi.mock("@/utils/todo/task-signals", () => ({ signalTask: vi.fn() }));
import { getTodoState, saveTodoState } from "@/utils/todo/storage";
import { executeAction } from "./execute";
import { defaultTaskWorkflows } from "./task-workflows";
import { upgradeAction } from "./upgrade";
vi.mock("./workspace-store", () => ({
  getWorkflows: async () => ({
    rules: defaultTaskWorkflows(),
    enabled: true,
    since: {},
  }),
  hashId: (...parts: unknown[]) => JSON.stringify(parts),
  reserveRun: async () => true,
  finishRun: async () => {},
}));
vi.mock("@/utils/prisma", () => ({ default: {} }));
import type { TaskRule } from "@/utils/todo/task-rules";
import type { RuleAction } from "./workspace";
import { syncTodoCalendar } from "@/utils/todo/calendar-service";

vi.mock("server-only", () => ({}));
vi.mock("@/utils/todo/storage", () => ({
  assertTodoOwner: vi.fn(),
  getTodoState: vi.fn(),
  saveTodoState: vi.fn(),
}));
vi.mock("@/utils/todo/integration-store", () => ({
  getTodoIntegration: vi.fn(async () => ({
    taskRules: defaultTaskPreferences(),
    timezone: "America/Los_Angeles",
  })),
}));
vi.mock("@/utils/ai-routing/dispatch", () => ({ actionCompletion: vi.fn() }));
vi.mock("@/utils/todo/calendar-service", () => ({
  syncTodoCalendar: vi.fn(async () => ({ kind: "created" })),
}));

const logger = createTestLogger();
const selected = {
  id: "task",
  title: "Discuss budget tomorrow at 10",
  createdAt: Date.parse("2026-11-05T10:30:00Z"),
  notes: "Budget",
};
const other = { ...selected, id: "other", title: "Unrelated task" };
function apply(kind: TaskRule["action"], changes: Partial<RuleAction> = {}) {
  return executeAction(
    "owner",
    {
      source: "notes",
      key: "r",
      name: "Rule",
      item: { id: "src", title: "sample", text: "source text" },
      action: upgradeAction(
        { kind: `tasks.${kind}`, target: "task", ...changes },
        true,
      ),
    },
    logger,
  );
}
function saved() {
  return vi.mocked(saveTodoState).mock.calls[0][2];
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getTodoState).mockImplementation(async () => ({
    revision: "a",
    tasks: structuredClone([selected, other]),
  }));
  vi.mocked(actionCompletion).mockImplementation(async () =>
    Response.json({
      choices: [
        {
          message: {
            tool_calls: [
              {
                function: {
                  name: "record_deadline",
                  arguments: JSON.stringify({
                    has_deadline: true,
                    local_datetime: "2026-11-05T10:00:00",
                    expression: "tomorrow at 10",
                    estimated_seconds: 900,
                    calendar_kind: "event",
                    calendar_explicit_time: true,
                  }),
                },
              },
            ],
          },
        },
      ],
    }),
  );
});
describe("task actions from another tab", () => {
  it("uses the existing task tool and the account timezone, with a cutoff scoped to one task", async () => {
    await apply("tomorrow", { value: 4 });
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    const request = JSON.parse(
      String(vi.mocked(actionCompletion).mock.calls[0][2].body),
    );
    expect(request.messages[0].content).toContain("04:00");
    expect(request.messages[0].content).toContain("2026-11-05T02:30:00");
    expect(request.tools[0].function.name).toBe("record_deadline");
    expect(request.messages[1].content).toBe(
      `${selected.title}\n${selected.notes}`,
    );
    expect(saved()[0]).toMatchObject({
      rulePolicy: { lateNightHour: 4 },
      estimatedSeconds: 900,
      deadline: { at: Date.parse("2026-11-05T18:00:00Z") },
    });
    expect(saved()[1]).toEqual(other);
    expect(taskPolicy().lateNightHour).toBe(5);
  });
  it("keeps a manually edited deadline, including during re-analysis", async () => {
    const manual = {
      ...selected,
      deadlineOverride: true,
      deadline: { at: 12_345 },
    };
    vi.mocked(getTodoState).mockImplementation(async () => ({
      revision: "b",
      tasks: [structuredClone(manual)],
    }));
    await apply("instruction", { text: "Use travel time." });
    expect(saved()[0]).toMatchObject({
      deadline: manual.deadline,
      estimatedSeconds: 900,
      rulePolicy: { instruction: "Use travel time." },
    });
  });
  it("only updates the estimate when the trigger did not request deadline analysis", async () => {
    const original = {
      ...selected,
      deadline: { at: 12_345 },
      alerted: "last reminder",
      aiEvidence: { calendar_kind: "none" },
      aiState: "needs-analysis",
      analysisHash: "previous",
    };
    vi.mocked(getTodoState).mockImplementation(async () => ({
      revision: "b",
      tasks: [structuredClone(original)],
    }));
    await apply("estimate");
    expect(saved()[0]).toMatchObject({
      ...original,
      estimatedSeconds: 900,
      rulePolicy: { estimateWork: true },
    });
    vi.mocked(getTodoState).mockResolvedValue({
      revision: "c",
      tasks: saved(),
    });
    await apply("analyze");
    expect(actionCompletion).toHaveBeenCalledTimes(2);
  });
  it("avoids clobbering a user edit during analysis", async () => {
    vi.mocked(getTodoState)
      .mockResolvedValueOnce({ revision: "before", tasks: [selected] })
      .mockResolvedValueOnce({
        revision: "after",
        tasks: [{ ...selected, notes: "A recent edit" }],
      });
    await expect(apply("analyze")).rejects.toThrow("edits were kept");
    expect(saveTodoState).not.toHaveBeenCalled();
  });
  it("honors a changed prompt on a previously analyzed target", async () => {
    await apply("analyze");
    vi.mocked(getTodoState).mockResolvedValue({
      revision: "b",
      tasks: saved(),
    });
    await apply("analyze", {
      transform: {
        format: "task",
        skipUnchanged: true,
        prompt: "Focus on the travel estimate.",
      },
    });
    expect(actionCompletion).toHaveBeenCalledTimes(2);
  });
  it("does not rerun the AI for a task whose own deadline change was just observed", async () => {
    await apply("analyze");
    const updated = saved();
    vi.mocked(getTodoState).mockResolvedValue({
      revision: "b",
      tasks: updated,
    });
    await apply("analyze");
    expect(actionCompletion).toHaveBeenCalledTimes(1);
  });
  it.each([
    "urgent",
    "remind",
  ] as const)("delivers %s immediately to the selected task without changing the default timing", async (kind) => {
    await apply(kind);
    expect(signalTask).toHaveBeenCalledWith(
      "owner",
      selected,
      kind,
      "notes",
      expect.objectContaining({ id: "src" }),
      undefined,
    );
    expect(saveTodoState).not.toHaveBeenCalled();
    expect(actionCompletion).not.toHaveBeenCalled();
  });
  it.each([
    "timed",
    "all_day",
    "duplicates",
  ] as const)("delegates %s to duplicate-aware calendar handling", async (kind) => {
    await apply(kind);
    expect(syncTodoCalendar).toHaveBeenCalledWith(
      "owner",
      selected.id,
      logger,
      undefined,
      undefined,
      kind,
      ...(kind !== "duplicates" ? [true] : []),
    );
    expect(actionCompletion).not.toHaveBeenCalled();
  });
});
