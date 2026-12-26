import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ history: vi.fn(), owner: vi.fn() }));
vi.mock("./combined-history", () => ({ combinedHistory: mocks.history }));
vi.mock("@/utils/beeper/connection", () => ({
  assertBeeperOwner: mocks.owner,
}));
import { preparePrompt } from "@/utils/automation/prepare";
import { commandDefaults } from "@/utils/automation/workspace";
import { createScopedLogger } from "@/utils/logger";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
vi.mock("@/utils/ai-routing/dispatch", () => ({ actionCompletion: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it.each([
  "",
  "Reply in Spanish",
])("drafts from the requested thread and user guidance, with one metered request", async (requirements) => {
  mocks.history.mockResolvedValue({
    items: [
      {
        text: "Can we meet?",
        sender: "Alex",
        deleted: false,
        outgoing: false,
        time: "2026-11-02",
        attachments: [],
      },
      {
        text: "Old removed text",
        sender: "Alex",
        deleted: true,
        time: "2026-11-03",
        attachments: [],
      },
    ],
  });
  const request = vi.mocked(actionCompletion).mockResolvedValue(
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              title: "Reply",
              text: "Yes, when works?",
            }),
          },
          finish_reason: "stop",
        },
      ],
    }),
  );

  await expect(
    preparePrompt(commandDefaults[2], {
      id: "event",
      title: "Conversation",
      text: requirements,
      argument: requirements,
      chatId: "thread-a",
    })!("owner", createScopedLogger("prompt-test")),
  ).resolves.toMatchObject({ text: "Yes, when works?" });
  expect(mocks.owner).toHaveBeenCalledWith("owner");
  expect(mocks.history).toHaveBeenCalledWith("owner", "thread-a");
  expect(request).toHaveBeenCalledTimes(1);
  const req = request.mock.calls[0][2] as {
    body: string;
    headers: Record<string, string>;
  };
  expect(req.headers["x-inbox-zero-feature"]).toBe("Messages /draft reply");
  const content = JSON.parse(JSON.parse(req.body).messages.at(-1).content);
  expect(content.argument).toBe(requirements);
  expect(content.transcript.map((m: { text: string }) => m.text)).toEqual([
    "Can we meet?",
  ]);
});
