import { describe, expect, it, vi, beforeEach } from "vitest";
import { createScopedLogger } from "@/utils/logger";
import type { ChatMessage } from "@/utils/beeper/types";
import { combinedHistory } from "@/utils/messages/combined-history";
import { getTodoState } from "@/utils/todo/storage";
import {
  conversationContext,
  mailMatchHistory,
  mailThreadContext,
  tabContext,
} from "./context";
import { mailboxProvider, ruleMailbox } from "./mail-target";

vi.mock("server-only", () => ({}));
vi.mock("@/utils/messages/combined-history", () => ({
  combinedHistory: vi.fn(),
}));
vi.mock("@/utils/beeper/connection", () => ({ assertBeeperOwner: vi.fn() }));
vi.mock("@/utils/attention/store", () => ({ readAttention: vi.fn() }));
vi.mock("@/utils/beeper/service", () => ({ listConversations: vi.fn() }));
vi.mock("@/utils/calendar/month-service", () => ({
  getCalendarMonth: vi.fn(),
}));
vi.mock("@/utils/contacts/directory", () => ({ contactDirectory: vi.fn() }));
vi.mock("@/utils/todo/storage", () => ({ getTodoState: vi.fn() }));
vi.mock("./mail-target", () => ({
  mailboxProvider: vi.fn(),
  ruleMailbox: vi.fn(),
}));

const logger = createScopedLogger("rule-context-test");
const page = vi.mocked(combinedHistory);
beforeEach(() => {
  vi.resetAllMocks();
});
describe("context boundaries", () => {
  it("counts recent nonempty lines even when the cutoff falls within a multiline chat", async () => {
    const items = [message(1, "first"), message(2, "one\ntwo\n\nthree")];
    page.mockResolvedValue({ items, cursor: null, hasMore: false });
    expect(
      (
        await conversationContext("u", "a", { scope: "lines", historyLimit: 1 })
      ).map((m) => m.text),
    ).toEqual(["three"]);
    const lines = await conversationContext("u", "a", {
      scope: "lines",
      historyLimit: 2,
    });
    expect(lines.map((m) => m.text)).toEqual(["two\nthree"]);
    expect(lines[0].id).toBe("2");
  });
  it("continues across pages until it has enough nonempty lines within the event boundary", async () => {
    page
      .mockResolvedValueOnce({
        items: [
          message(6, "newer"),
          { ...message(5), deleted: true },
          message(4, "last"),
          message(3, "  "),
        ],
        cursor: "more",
        hasMore: true,
      })
      .mockResolvedValueOnce({
        items: [message(2, "outside\r\nfirst\r\n \r\nsecond")],
        cursor: "older",
        hasMore: true,
      });
    const rows = await conversationContext("u", "a", {
      scope: "lines",
      historyLimit: 3,
      before: 5000,
    });
    expect(rows.map(({ id, text }) => [id, text])).toEqual([
      ["2", "first\nsecond"],
      ["4", "last"],
    ]);
    expect(page).toHaveBeenCalledTimes(2);
  });
  it("reads beyond 100 lines across history pages and stops at the requested count", async () => {
    for (const end of [300, 200, 100]) {
      page.mockResolvedValueOnce({
        items: Array.from({ length: 100 }, (_, index) => message(end - index)),
        cursor: String(end - 100),
        hasMore: true,
      });
    }
    const rows = await conversationContext("u", "a", {
      scope: "lines",
      historyLimit: 250,
    });
    expect(rows.map((row) => row.text)).toEqual(
      Array.from({ length: 250 }, (_, i) => String(i + 51)),
    );
    expect(page).toHaveBeenCalledTimes(3);
  });
  it("keeps the full text and attachment-only messages when All is selected", async () => {
    const attachment: ChatMessage = {
      ...message(2, ""),
      attachments: [
        { name: "map.png", type: "image", mime: "image/png", index: 0 },
      ],
    };
    page.mockResolvedValue({
      items: [message(1, "one\n\ntwo"), attachment],
      cursor: null,
      hasMore: false,
    });
    expect(
      await conversationContext("u", "a", { scope: "lines" }),
    ).toMatchObject([
      { text: "one\n\ntwo" },
      { text: "", attachments: ["map.png"] },
    ]);
  });
  it("loads all pages, excludes deleted items, de-duplicates overlaps and bounds a read to the event time", async () => {
    page
      .mockResolvedValueOnce({
        items: [message(4), message(3), { ...message(9), deleted: true }],
        hasMore: true,
        cursor: "3",
      })
      .mockResolvedValueOnce({
        items: [message(3), message(2), message(1)],
        hasMore: false,
        cursor: null,
      });
    const result = await conversationContext("u", "a", {
      scope: "lines",
      before: 3000,
    });
    expect(result.map((m) => m.text)).toEqual(["1", "2", "3"]);
    expect(page).toHaveBeenCalledTimes(2);
  });
  it("does not charge for an empty scope or pass clipped data when paging stalls or the thread is too big", async () => {
    expect(
      await conversationContext("u", "a", { scope: "lines", historyLimit: 0 }),
    ).toEqual([]);
    expect(page).not.toHaveBeenCalled();
    page.mockResolvedValue({
      items: [message(2)],
      cursor: "repeated",
      hasMore: true,
    });
    await expect(
      conversationContext("u", "a", { scope: "lines" }),
    ).rejects.toThrow(/history|thread/i);
    page.mockResolvedValue({
      items: [message(1, "a".repeat(110_000))],
      cursor: null,
      hasMore: false,
    });
    await expect(
      conversationContext("u", "a", { scope: "lines" }),
    ).rejects.toThrow(/shorter|fewer|smaller/i);
  });
  it("does not count another member's older messages before checking a merged chat's unscanned range", async () => {
    page
      .mockResolvedValueOnce({
        items: [message(10), message(2)],
        cursor: "again",
        hasMore: true,
        scanned: [
          {
            chatId: "one",
            oldestTime: new Date(10_000).toISOString(),
            hasMore: true,
          },
        ],
      })
      .mockResolvedValueOnce({
        items: [message(8)],
        cursor: null,
        hasMore: false,
      });
    expect(
      (
        await conversationContext("u", "a", { scope: "lines", historyLimit: 2 })
      ).map((m) => m.text),
    ).toEqual(["8", "10"]);
  });
  it("keeps distinct messages with equal provider ids in a combined thread", async () => {
    page.mockResolvedValueOnce({
      items: [message(1, "left"), { ...message(1, "right"), chatId: "b" }],
      cursor: null,
      hasMore: false,
    });
    const items = await conversationContext("u", "combined", {
      scope: "lines",
    });
    expect(new Set(items.map((m) => m.id)).size).toBe(2);
    expect(items.map((m) => m.text).sort()).toEqual(["left", "right"]);
  });
  it("uses the configured preview size for one source without expanding other tabs", async () => {
    vi.mocked(getTodoState).mockResolvedValue({
      revision: "a",
      tasks: Array.from({ length: 10 }, (_, i) => ({
        id: String(i),
        title: String(i),
        notes: "",
        createdAt: i + 1,
        updatedAt: i + 1,
      })),
    });
    const result = await tabContext("u", ["notes", "tasks", "notes"], logger, {
      domain: "notes",
      limit: 3,
    });
    expect(result.Notes).toEqual([
      { title: "9", text: "" },
      { title: "8", text: "" },
      { title: "7", text: "" },
    ]);
    expect(result.Tasks).toHaveLength(5);
    expect(getTodoState).toHaveBeenCalledTimes(2);
  });
  it("selects the eight newest prior emails in the owned thread for a standard match", async () => {
    const base = 1_000_000_000_000;
    const mail = (id: number, threadId = "owned") => ({
      id: String(id),
      threadId,
      internalDate: String(base + id * 1000),
      textPlain: `body ${id}`,
      headers: { from: "sender@example.org", subject: "Example", date: "" },
    });
    const getThreadMessages = vi.fn(async () => [
      mail(11),
      mail(12),
      mail(10, "another"),
      ...Array.from({ length: 9 }, (_, i) => mail(i + 1)),
    ]);
    vi.mocked(ruleMailbox).mockResolvedValue({
      id: "box",
      email: "user@example.org",
    } as Awaited<ReturnType<typeof ruleMailbox>>);
    vi.mocked(mailboxProvider).mockResolvedValue({
      getThreadMessages,
    } as unknown as Awaited<ReturnType<typeof mailboxProvider>>);
    const history = await mailMatchHistory(
      "u",
      {
        id: "event",
        title: "Email",
        text: "now",
        mailboxId: "box",
        messageId: "11",
        threadId: "owned",
        time: base + 11_000,
      },
      logger,
    );
    expect(history.map((m) => m.content)).toEqual(
      Array.from({ length: 8 }, (_, i) => `body ${9 - i}`),
    );
    expect(getThreadMessages).toHaveBeenCalledExactlyOnceWith("owned");
  });
  it.each([
    1, 250,
  ])("reads the %i most recent emails before the selected email in the owned thread", async (count) => {
    const selected = count + 2;
    const mail = (i: number) => ({
      id: String(i),
      threadId: "t",
      internalDate: String(1_000_000_000_000 + i * 1000),
      textPlain: `body ${i}\nsecond line`,
      headers: { from: "x@example.org", subject: "Example", date: "" },
    });
    const getThreadMessages = vi.fn(async () =>
      Array.from({ length: selected + 1 }, (_, i) => mail(selected + 1 - i)),
    );
    vi.mocked(ruleMailbox).mockResolvedValue({
      id: "box",
      email: "me@example.org",
    } as Awaited<ReturnType<typeof ruleMailbox>>);
    vi.mocked(mailboxProvider).mockResolvedValue({
      getMessage: async () => mail(selected),
      getThreadMessages,
    } as unknown as Awaited<ReturnType<typeof mailboxProvider>>);
    const result = await mailThreadContext(
      "u",
      {
        id: "event",
        title: "Email",
        text: `body ${selected}`,
        mailboxId: "box",
        messageId: String(selected),
      },
      { scope: "emails", historyLimit: count },
      logger,
    );
    expect(ruleMailbox).toHaveBeenCalledWith("u", "box");
    expect(getThreadMessages).toHaveBeenCalledWith("t");
    expect(result.map((m) => m.id)).toEqual(
      Array.from({ length: count }, (_, i) => String(i + 2)),
    );
    expect(result[0].text).toContain("body 2");
    expect(result[0].text).toContain("second line");
    vi.mocked(ruleMailbox).mockRejectedValueOnce(new Error("no access"));
    await expect(
      mailThreadContext(
        "u",
        {
          id: "event",
          title: "Email",
          text: "",
          mailboxId: "other",
          messageId: String(selected),
        },
        { scope: "emails" },
        logger,
      ),
    ).rejects.toThrow("no access");
    expect(getThreadMessages).toHaveBeenCalledTimes(1);
  });
});

function message(i: number, text = String(i)): ChatMessage {
  return {
    chatId: "a",
    id: String(i),
    time: new Date(i * 1000).toISOString(),
    text,
    outgoing: false,
    sender: "A",
    deleted: false,
    attachments: [],
  };
}
