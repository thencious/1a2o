import { beforeEach, expect, it, vi } from "vitest";
import { createScopedLogger } from "@/utils/logger";
import { localAgentsRequest } from "@/utils/agents/service";
import { readAttention } from "@/utils/attention/store";
import { getTodoState } from "@/utils/todo/storage";
import { listConversations } from "@/utils/beeper/service";
import { commandText, sendAgentCommand } from "./agent-command";
import type { RuleAction } from "./workspace";

vi.mock("server-only", () => ({}));
vi.mock("@/utils/agents/service", () => ({ localAgentsRequest: vi.fn() }));
vi.mock("@/utils/attention/store", () => ({ readAttention: vi.fn() }));
vi.mock("@/utils/todo/storage", () => ({ getTodoState: vi.fn() }));
vi.mock("@/utils/beeper/service", () => ({ listConversations: vi.fn() }));
vi.mock("@/utils/calendar/month-service", () => ({
  getCalendarMonth: vi.fn(),
}));
vi.mock("@/utils/contacts/directory", () => ({ contactDirectory: vi.fn() }));

const logger = createScopedLogger("automation-agents-test");
const action: RuleAction = {
  kind: "agents.draft",
  target: "selected",
  text: "Prepare a briefing.",
};
const event = {
  id: "mail",
  title: "Notes",
  text: "Example meeting request from Alice",
};
beforeEach(() => {
  vi.clearAllMocks();
});

it("never shares messages or the source item when no context tab was chosen", async () => {
  expect(await commandText("owner", action, "mail", event, logger)).toBe(
    action.text,
  );
  expect(readAttention).not.toHaveBeenCalled();
  expect(getTodoState).not.toHaveBeenCalled();
  expect(listConversations).not.toHaveBeenCalled();
});

it("restricts context to the selected tabs, bounds previews and separates untrusted content from the instruction", async () => {
  vi.mocked(getTodoState).mockResolvedValue({
    revision: "one",
    tasks: Array.from({ length: 7 }, (_, i) => ({
      id: String(i),
      title: `Work ${i}`,
      createdAt: i,
      notes: "x".repeat(1000),
    })),
  });
  const command = await commandText(
    "owner",
    { ...action, context: ["mail", "tasks"] },
    "mail",
    event,
    logger,
  );
  const payload = JSON.parse(command.split("\n").at(-1)!);
  expect(command.split("\n")[0]).toBe(action.text);
  expect(payload.Mail).toMatchObject({ title: event.title, text: event.text });
  expect(payload.Tasks).toHaveLength(5);
  expect(payload.Tasks[0].title).toBe("Work 6");
  expect(payload.Tasks[0].text.length).toBeLessThanOrEqual(500);
  expect(readAttention).not.toHaveBeenCalled();
  expect(listConversations).not.toHaveBeenCalled();
});

it("refuses a stale conversation instead of sending to a replacement panel", async () => {
  vi.mocked(localAgentsRequest)
    .mockResolvedValueOnce({ panels: [{ id: "panel", chat_id: "selected" }] })
    .mockResolvedValueOnce({
      url: "ws://127.0.0.1:3011/terminal?ticket=example",
    })
    .mockResolvedValueOnce({ panels: [{ id: "panel", chat_id: "different" }] });
  await expect(
    sendAgentCommand("owner", "selected", "Example"),
  ).rejects.toThrow(/changed conversations/);
});

it("rejects a nonlocal agent destination before connecting", async () => {
  vi.mocked(localAgentsRequest)
    .mockResolvedValueOnce({ panels: [{ id: "panel", chat_id: "selected" }] })
    .mockResolvedValueOnce({
      url: "wss://invalid.example/terminal?ticket=example",
    });
  await expect(
    sendAgentCommand("owner", "selected", "Example"),
  ).rejects.toThrow(/Invalid local/);
});
