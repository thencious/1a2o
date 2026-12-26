import { describe, expect, it } from "vitest";
import { terminalModel } from "./panel-model";
import { agentEditorCommand } from "@/utils/actions/agents.validation";
import type {
  AgentPanel,
  AgentsMetadata,
  AgentTask,
} from "@/utils/agents/types";
import {
  byScheduleTime,
  remainingTime,
  scheduleEntries,
  scheduleModel,
  stepScheduleChoice,
  scheduleStatus,
} from "./agent-schedules";

const panel: AgentPanel = {
  id: "panel",
  chat_id: "chat",
  chat_title: "Old name",
  taskId: "early",
  taskIds: ["later", "early", "early", "cancelled"],
  model: "",
  effort: "Default",
  message: "",
  cwd: "",
  cwd_manual: false,
};
const metadata: AgentsMetadata = {
  chats: [{ id: "chat", title: "Renamed project", model: "", cwd: "" }],
  reset: null,
  resetError: "",
  levels: {},
  weekly: { resetsAt: 2_000_000, remainingPercent: 55, limitedUntil: null },
};
const base: AgentTask = {
  id: "early",
  status: "scheduled",
  message: "Review draft",
  due: 1_800_000,
  delay: "1:00",
  remaining: 3600,
  error: "",
  default_timer: false,
  default_due: null,
};
const weekly = { kind: "weekly", windowHours: 24, minRemaining: 10 } as const;

describe("agent scheduler", () => {
  it("keeps a scheduled prompt bound to its original thread after a CLI switch", () => {
    const {
      calls: [call],
    } = scheduleEntries(
      [
        {
          ...panel,
          chat_id: "different",
          chat_title: "New project",
          model: "new",
          effort: "high",
        },
      ],
      [{ ...base, chat_id: "chat", chat_title: "Original", cwd: "/original" }],
      metadata,
    );
    expect(call.title).toBe("Renamed project");
    expect(call.panel).toMatchObject({
      id: "panel",
      chat_id: "chat",
      cwd: "/original",
      model: "",
    });
  });
  it("uses the current title and keeps pending jobs visible when a panel is missing", () => {
    const { calls } = scheduleEntries(
      [panel],
      [
        base,
        { ...base, id: "later", status: "paused" },
        { ...base, id: "cancelled", status: "cancelled" },
        { ...base, id: "stale", status: "sent" },
        { ...base, id: "old-draft", status: "draft" },
        {
          ...base,
          id: "unlinked",
          chat_title: "Recovered",
          status: "scheduled",
        },
      ],
      metadata,
    );
    expect(calls.map((call) => [call.task.id, call.title, call.index])).toEqual(
      [
        ["later", "Renamed project", 1],
        ["early", "Renamed project", 2],
        ["unlinked", "Recovered", 1],
      ],
    );
  });
  it("keeps empty editors out of the count, numbered calls, and recovered queue", () => {
    const blank = { ...base, id: "later", status: "draft", message: " \t\n " };
    const { calls, previews } = scheduleEntries(
      [panel],
      [
        blank,
        base,
        { ...blank, id: "abandoned", status: "scheduled" },
        { ...blank, id: "paused", status: "paused" },
      ],
      metadata,
    );
    expect(calls.map((call) => [call.task.id, call.index])).toEqual([
      ["early", 1],
    ]);
    expect(previews.map((call) => call.task.id)).toEqual(["later"]);
    expect(scheduleStatus(blank)).toBe("New task");
    const filled = scheduleEntries(
      [panel],
      [{ ...blank, message: "Review", status: "scheduled" }, base],
    );
    expect(filled.calls.map((call) => call.index)).toEqual([1, 2]);
    expect(filled.previews).toHaveLength(0);
  });
  it("places non-urgent calls by the actual start of the window, even when no timed reset exists", () => {
    const task = { ...base, delay: weekly, due: null };
    expect(byScheduleTime(task, metadata)).toBe(2_000_000 - 86_400);
    expect(byScheduleTime(task)).toBe(Number.POSITIVE_INFINITY);
    expect(scheduleStatus(task)).toMatch(/waiting/i);
    expect(scheduleStatus({ ...task, status: "paused" }, metadata)).toBe(
      "Paused",
    );
    expect(remainingTime({ ...task, status: "paused" }, 2_500_000)).toBe(
      "01:00",
    );
  });
  it.each([
    [108_354, "30:05"],
    [3600, "01:00"],
    [562_800, "156:20"],
    [3599, "59:59"],
    [123, "02:03"],
    [59, "00:59"],
    [0.5, "00:01"],
    [-2, "00:00"],
  ])("shows a compact countdown for %s seconds", (seconds, label) => {
    expect(remainingTime({ ...base, due: 100 + seconds }, 100)).toBe(label);
  });
  it("shows inherited values without selecting them for the user", () => {
    const inherited = { model: "gpt-5.4", effort: "high" };
    const task = { ...base, model: "", effort: "Default", inherited };
    const label = scheduleModel(task, panel, metadata);
    expect(label).toMatchObject(inherited);
    expect(label.title).toContain("(panel)");
    expect(
      scheduleModel(
        task,
        { ...panel, model: "other", effort: "low" },
        metadata,
      ),
    ).toMatchObject({ model: "other", effort: "low" });
    expect(task).toMatchObject({ model: "", effort: "Default" });
    expect(
      scheduleModel(
        { ...task, model: "other", effort: "low" },
        panel,
        metadata,
      ),
    ).toEqual({
      model: "other",
      effort: "low",
      title: "other · low thinking",
    });
  });
  it("only names a default thinking level that the selected model supports", () => {
    const task = {
      ...base,
      model: "other",
      effort: "Default",
      inherited: { model: "gpt-5.4", effort: "high" },
    };
    expect(
      scheduleModel(task, panel, {
        ...metadata,
        levels: { other: ["low", "high"] },
      }).effort,
    ).toBe("high");
    expect(
      scheduleModel(task, panel, { ...metadata, levels: { other: ["low"] } })
        .effort,
    ).toBe("Default");
    expect(scheduleModel(task, panel).effort).toBe("Default");
    const catalog = {
      ...metadata,
      levels: { other: ["low"] },
      defaultEfforts: { other: "low" },
    };
    expect(scheduleModel(task, panel, catalog)).toMatchObject({
      effort: "low",
      title: "other · low thinking (model default)",
    });
    expect(scheduleModel(base)).toMatchObject({
      model: "Panel model",
      effort: "Default",
    });
  });
  it("steps from the active editor while keeping overrides local", () => {
    const options = {
      ...metadata,
      levels: { first: ["low", "medium", "high"], second: ["low", "medium"] },
    };
    const editor = { ...panel, model: "first", effort: "medium" };
    const event = {
      key: "ArrowUp",
      shiftKey: true,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      isComposing: false,
    };
    const choice = stepScheduleChoice(event, base, editor, options);
    expect(choice).toEqual({ model: "", effort: "high" });
    expect(
      stepScheduleChoice(
        { ...event, key: "ArrowDown", ctrlKey: true },
        { ...base, ...choice },
        editor,
        options,
      ),
    ).toEqual({ model: "second", effort: "Default" });
    expect(
      stepScheduleChoice({ ...event, key: "ArrowDown" }, base, editor, options),
    ).toEqual({ model: "", effort: "low" });
    expect(
      stepScheduleChoice({ ...event, ctrlKey: true }, base, editor, options),
    ).toBeUndefined();
    expect(scheduleModel(base, editor, options)).toMatchObject({
      model: "first",
      effort: "medium",
    });
  });
  it("reads the current model footer and ignores lookalike text in command output", () => {
    const cols = 42;
    const rows = [
      "  GPT-6.2-Sol low",
      "›  GPT-6.2-Sol low",
      "─".repeat(cols),
      "  GPT-6.3-Astra xhigh · 90% left",
    ];
    const terminal = {
      cols,
      rows: rows.length,
      buffer: {
        active: {
          baseY: 0,
          cursorY: 1,
          getLine: (index: number) => ({
            translateToString: () => rows[index],
          }),
        },
      },
    } as unknown as Parameters<typeof terminalModel>[0];
    expect(terminalModel(terminal)).toEqual({
      model: "gpt-6.3-astra",
      effort: "xhigh",
    });
    rows[3] = "  GPT-6.1 Terra high";
    expect(terminalModel(terminal)).toEqual({
      model: "gpt-6.1-terra",
      effort: "high",
    });
    rows[2] = "ordinary text";
    expect(terminalModel(terminal)).toBeUndefined();
  });
  it("accepts regular and weekly delays and rejects impossible thresholds", () => {
    const valid = (delay: unknown) =>
      agentEditorCommand.safeParse({ op: "timer", delay }).success;
    expect(valid("1:30")).toBe(true);
    expect(valid(weekly)).toBe(true);
    expect(valid({ ...weekly, minRemaining: 100 })).toBe(false);
    expect(valid({ ...weekly, windowHours: 0 })).toBe(false);
    expect(valid({ ...weekly, windowHours: 169 })).toBe(false);
    expect(valid({ ...weekly, windowHours: 48, minRemaining: 20 })).toBe(true);
  });
});
