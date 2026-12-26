import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  root: "",
  state: {} as any,
  tasks: [] as any[],
  send: vi.fn(),
  checkpoint: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/utils/local-workspace", () => ({
  localWorkspaceRoot: () => mocks.root,
}));
vi.mock("@/utils/encryption", () => ({
  encryptToken: (s: string) => `v1:${Buffer.from(s).toString("base64")}`,
  decryptToken: (s: string) => Buffer.from(s.slice(3), "base64").toString(),
}));
vi.mock("@/utils/calendar/month-service", () => ({
  getCalendarMonth: vi.fn(),
}));
vi.mock("@/utils/contacts/directory", () => ({ contactDirectory: vi.fn() }));
vi.mock("@/utils/prisma", () => ({ default: {} }));
vi.mock("./storage", () => ({
  getTodoState: async () => ({ tasks: mocks.tasks }),
}));
vi.mock("./integration-store", () => ({
  updateTodoIntegration: async (_user: string, change: any) =>
    change(mocks.state, mocks.checkpoint),
}));
vi.mock("@/utils/mcp/safe-fetch", () => ({ safePublicFetch: mocks.send }));
import { runTodoReminders } from "./reminders";
import {
  getWorkflows,
  saveWorkflowConfig,
} from "@/utils/automation/workspace-store";
const now = Date.parse("2026-11-01T12:00:00Z");
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (mocks.root.startsWith(join(tmpdir(), "task-reminders-")))
    await rm(mocks.root, { recursive: true, force: true });
});
beforeEach(async () => {
  vi.stubEnv("LOCAL_BEEPER_OWNER_ID", "owner");
  mocks.root = await mkdtemp(join(tmpdir(), "task-reminders-"));
  vi.clearAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(now);
  mocks.state = {
    ntfyTopic: "https://ntfy.sh/example",
    ntfyToken: "private-token",
    timezone: "America/Los_Angeles",
    taskUrl: "http://localhost:3000/account/todo",
    reminders: {},
  };
  mocks.tasks = [
    {
      id: "one",
      title: "Sample deadline",
      notes: "",
      createdAt: 1,
      deadline: { at: now + 7_200_000 },
      estimatedSeconds: 3600,
    },
  ];
  mocks.send.mockResolvedValue(new Response("{}", { status: 200 }));
});
it.each([
  true,
  false,
])("keeps an opted-in late alert visible and never sends it twice (phone already reserved %s)", async (reserved) => {
  const config = await getWorkflows("owner", "tasks");
  await saveWorkflowConfig("owner", {
    ...config,
    domain: "tasks",
    rules: config.rules.map((rule) => ({
      ...rule,
      actions: rule.actions.map((action) =>
        action.kind === "tasks.remind" ? { ...action, runLate: true } : action,
      ),
    })),
  });
  if (reserved) await runTodoReminders("owner", now);
  else {
    mocks.state.ntfyTopic = "";
    await runTodoReminders("owner", now);
    mocks.state.ntfyTopic = "https://ntfy.sh/example";
  }
  const later = now + 28 * 3_600_000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(later);
  for (let i = 0; i < 2; i++) {
    const next = await runTodoReminders("owner", later);
    expect(next.signals.filter((s) => s.kind === "remind")).toMatchObject([
      { at: now + 3_600_000, recordedAt: later },
    ]);
    expect(mocks.send).toHaveBeenCalledTimes(1);
  }
  const expired = later + 25 * 3_600_000;
  clock.mockReturnValue(expired);
  expect(
    (await runTodoReminders("owner", expired)).signals.filter(
      (s) => s.kind === "remind",
    ),
  ).toEqual([]);
  expect(mocks.send).toHaveBeenCalledTimes(1);
});
it("schedules once at the work-start threshold with server-only authorization and resumes without duplicate sends", async () => {
  const result = await runTodoReminders("owner", now);
  expect(result.queued).toBe(1);
  expect(mocks.send).toHaveBeenCalledTimes(1);
  expect(mocks.send.mock.calls[0][1]).toMatchObject({
    method: "POST",
    headers: {
      Authorization: "Bearer private-token",
      Delay: String((now + 3_600_000) / 1000),
    },
  });
  await runTodoReminders("owner", now + 1000);
  expect(mocks.send).toHaveBeenCalledTimes(1);
});
it("cancels on completion and replaces an edited deadline using the same sequence URL", async () => {
  await runTodoReminders("owner", now);
  mocks.tasks[0].deadline.at += 3_600_000;
  await runTodoReminders("owner", now + 1000);
  expect(mocks.send.mock.calls.map((call) => call[1].method)).toEqual([
    "POST",
    "DELETE",
    "POST",
  ]);
  expect(new Set(mocks.send.mock.calls.map((call) => call[0])).size).toBe(1);
  mocks.tasks[0].completedAt = now + 2000;
  await runTodoReminders("owner", now + 2000);
  expect(mocks.send.mock.calls.at(-1)![1].method).toBe("DELETE");
});
it("does not notify twice when the title changes after a reserved alert has fired", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  await runTodoReminders("owner", now);
  mocks.tasks[0].title = "Revised";
  const later = now + 3_601_000;
  clock.mockReturnValue(later);
  await runTodoReminders("owner", later);
  mocks.tasks[0].title = "Another change";
  await runTodoReminders("owner", later);
  expect(mocks.send).toHaveBeenCalledTimes(1);
  expect(Object.values(mocks.state.reminders)).toMatchObject([
    { state: "delivered" },
  ]);
});
it("waits for the scheduling window and reports provider failures without claiming success", async () => {
  mocks.tasks[0].deadline.at = now + 100 * 3_600_000;
  expect((await runTodoReminders("owner", now)).waiting).toBe(1);
  expect(mocks.send).not.toHaveBeenCalled();
  mocks.tasks[0].deadline.at = now + 7_200_000;
  mocks.send.mockResolvedValue(new Response(null, { status: 403 }));
  const result = await runTodoReminders("owner", now);
  expect(result.queued).toBe(0);
  expect(result.errors[0]).toContain("403");
  expect(mocks.state.reminders).toEqual({});
});
