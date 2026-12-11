import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ history: vi.fn(), owner: vi.fn() }));
vi.mock("./combined-history", () => ({ combinedHistory: mocks.history }));
vi.mock("@/utils/beeper/connection", () => ({
  assertBeeperOwner: mocks.owner,
}));
import { generateConversationDraft } from "./reply-draft";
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
  const fetch = vi
    .fn()
    .mockResolvedValue(
      Response.json({
        choices: [
          { message: { content: "Yes, when works?" }, finish_reason: "stop" },
        ],
      }),
    );
  vi.stubGlobal("fetch", fetch);
  await expect(
    generateConversationDraft("owner", "thread-a", requirements),
  ).resolves.toEqual({ text: "Yes, when works?" });
  expect(mocks.owner).toHaveBeenCalledWith("owner");
  expect(mocks.history).toHaveBeenCalledWith("owner", "thread-a");
  expect(fetch).toHaveBeenCalledTimes(1);
  const req = fetch.mock.calls[0][1];
  expect(req.headers["x-inbox-zero-feature"]).toBe("Messages /draft reply");
  const content = JSON.parse(JSON.parse(req.body).messages.at(-1).content);
  expect(content.requirements).toBe(requirements);
  expect(content.transcript.map((m: { text: string }) => m.text)).toEqual([
    "Can we meet?",
  ]);
});
