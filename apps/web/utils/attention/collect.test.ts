import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { AttentionState } from "./types";
const mocks = vi.hoisted(() => ({
  state: {} as AttentionState,
  mail: vi.fn(),
  messages: vi.fn(),
  chats: vi.fn(),
  accounts: vi.fn(),
  contacts: vi.fn(),
  search: vi.fn(),
  tasks: vi.fn(),
  agents: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/utils/prisma", () => ({
  default: {
    emailAccount: {
      findMany: async () => [
        {
          id: "account",
          email: "owner@example.test",
          account: { provider: "google" },
        },
      ],
    },
  },
}));
vi.mock("@/utils/email/provider", () => ({
  createEmailProvider: async () => ({ getMessagesWithPagination: mocks.mail }),
}));
vi.mock("@/utils/beeper/connection", () => ({
  beeperInbox: async () => ({
    settings: { groups: [] },
    client: {
      chats: { list: mocks.chats },
      accounts: { list: mocks.accounts },
    },
  }),
  beeperSession: async () => ({
    client: { messages: { list: mocks.messages, search: mocks.search } },
  }),
}));
// This directory is an in-memory fixture without any on-disk revisions.
vi.mock("@/utils/contacts/files", () => ({ contactFiles: {} }));
vi.mock("@/utils/contacts/directory", () => ({
  contactDirectory: mocks.contacts,
}));
vi.mock("@/utils/todo/storage", () => ({ getTodoState: mocks.tasks }));
vi.mock("@/utils/todo/integration-store", () => ({
  getTodoIntegration: async () => ({}),
}));
vi.mock("./agents", () => ({ readAgentAttention: mocks.agents }));
vi.mock("./store", () => ({
  readAttention: async () => structuredClone(mocks.state),
  updateAttention: async (
    _user: string,
    change: (value: AttentionState) => unknown,
  ) => change(mocks.state),
}));
import { createScopedLogger } from "@/utils/logger";
import { collectAttention } from "./collect";
const now = Date.parse("2026-11-02T12:00:00Z");
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv("LOCAL_BEEPER_ENABLED", "true");
  vi.stubEnv("LOCAL_AGENTS_ENABLED", "true");
  mocks.state = {
    startedAt: now - 60_000,
    checkpoints: {},
    events: {},
    agents: {},
  };
  mocks.mail.mockReset().mockResolvedValue({ messages: [] });
  mocks.messages.mockReset().mockResolvedValue({ items: [], hasMore: false });
  mocks.search.mockReset().mockResolvedValue({ items: [], hasMore: false });
  mocks.accounts.mockReset().mockResolvedValue([]);
  mocks.contacts.mockReset().mockResolvedValue({ accounts: [] });
  mocks.chats.mockReset().mockResolvedValue({
    items: [
      {
        id: "chat",
        title: "Sample chat",
        accountID: "whatsapp",
        network: "WhatsApp",
        type: "single",
        unreadCount: 1,
      },
    ],
    hasMore: false,
  });
  mocks.tasks.mockReset().mockResolvedValue({ tasks: [] });
  mocks.agents.mockReset().mockResolvedValue([]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
it("uses bounded metadata pages for notifications and preserves complete content for mail rules", async () => {
  const logger = createScopedLogger("attention-test");
  mocks.mail.mockResolvedValueOnce({ messages: [], nextPageToken: "more" });
  await collectAttention("owner", logger);
  expect(mocks.mail).toHaveBeenCalledTimes(2);
  expect(mocks.mail).toHaveBeenLastCalledWith(
    expect.objectContaining({
      format: "metadata",
      maxResults: 20,
      pageToken: "more",
      unreadOnly: true,
    }),
  );
  await collectAttention("owner", logger, {
    sources: new Set(["mail"]),
    events: [],
    mail: vi.fn(),
  });
  expect(mocks.mail).toHaveBeenLastCalledWith(
    expect.objectContaining({
      format: "full",
      maxResults: 20,
      unreadOnly: false,
    }),
  );
});
it("collects new incoming events and due tasks once without replaying old mail or sent messages", async () => {
  const mail = {
    id: "mail",
    threadId: "thread",
    internalDate: String(now - 1000),
    headers: { from: "Sender" },
    subject: "Subject",
  };
  mocks.mail.mockResolvedValue({
    messages: [
      mail,
      { ...mail, id: "old", internalDate: String(now - 120_000) },
      { ...mail, id: "spam", labelIds: ["SPAM"] },
    ],
  });
  const message = {
    id: "message",
    chatID: "chat",
    timestamp: new Date(now - 1000).toISOString(),
    text: "Hello",
  };
  mocks.messages.mockResolvedValue({
    items: [
      message,
      { ...message, id: "sent", isSender: true },
      { ...message, id: "read", isUnread: false },
    ],
    hasMore: false,
  });
  mocks.tasks.mockResolvedValue({
    tasks: [
      {
        id: "task",
        title: "Sample task",
        createdAt: now - 30_000,
        deadline: { at: now + 3_600_000 },
        estimatedSeconds: 3601,
      },
    ],
  });
  const logger = createScopedLogger("attention-test");
  const first = await collectAttention("owner", logger);
  expect(first.counts).toMatchObject({ mail: 1, messages: 1, todo: 1 });
  expect(first.events).toHaveLength(3);
  const again = await collectAttention("owner", logger);
  expect(again.events).toHaveLength(3);
  mocks.state.events[first.events[0].id].deliveredAt = now;
  expect((await collectAttention("owner", logger)).events).toHaveLength(2);
});
it("ignores stale unread messages returned outside the requested checkpoint window", async () => {
  mocks.state.startedAt = now - 24 * 60 * 60_000;
  mocks.state.checkpoints.messages = now - 5000;
  mocks.messages.mockResolvedValue({
    items: [
      {
        id: "stale-unread",
        chatID: "chat",
        timestamp: new Date(now - 3_600_000).toISOString(),
        isUnread: true,
        text: "Old",
      },
    ],
    hasMore: false,
  });
  const result = await collectAttention(
    "owner",
    createScopedLogger("attention-test"),
  );
  expect(result.events).toEqual([]);
  expect(result.counts.messages).toBe(0);
});

it("uses saved WhatsApp contact names and cleans names on previously queued notifications", async () => {
  const phone = "+15555550123";
  mocks.contacts.mockResolvedValue({
    accounts: [
      {
        id: "saved",
        contacts: [{ id: "person", name: "Alex Lee", phoneNumber: phone }],
      },
    ],
  });
  mocks.chats.mockResolvedValue({
    items: [
      {
        id: "chat",
        accountID: "whatsapp",
        type: "single",
        network: "WhatsApp",
        title: `${phone} (WA)`,
        unreadCount: 1,
      },
    ],
    hasMore: false,
  });
  mocks.messages.mockResolvedValue({
    items: [
      {
        id: "new",
        chatID: "chat",
        timestamp: new Date(now - 1000).toISOString(),
        text: "New",
      },
    ],
    hasMore: false,
  });
  mocks.state.events.queued = {
    id: "queued",
    title: "Jamie (WA) \u00b7 WhatsApp",
    body: "Queued",
    tab: "messages",
    at: now - 3000,
    path: "/account/messages?chatId=other-chat",
  };

  const result = await collectAttention(
    "owner",
    createScopedLogger("attention-test"),
  );

  expect(result.events.map((event) => event.title)).toEqual([
    "Jamie \u00b7 WhatsApp",
    "Alex Lee \u00b7 WhatsApp",
  ]);
  expect(mocks.state.events.queued.title).toBe("Jamie \u00b7 WhatsApp");
});
it("keeps the failed source's checkpoint so delivery can catch up", async () => {
  mocks.state.checkpoints["mail:account"] = now - 30_000;
  mocks.mail.mockRejectedValue(new Error("temporarily unavailable"));
  const result = await collectAttention(
    "owner",
    createScopedLogger("attention-test"),
  );
  expect(result.errors).toContain(
    "Mail notification source is temporarily unavailable.",
  );
  expect(mocks.state.checkpoints["mail:account"]).toBe(now - 30_000);
  expect(mocks.state.checkpoints.messages).toBe(now);
});
it("uses the latest focused conversation even when it changes during provider collection", async () => {
  mocks.messages.mockImplementation(async () => {
    mocks.state.messageViews = {
      window: { chatId: "chat", active: true, sequence: 1, at: now },
    };
    return {
      items: [
        {
          id: "incoming",
          chatID: "chat",
          timestamp: new Date(now - 1000).toISOString(),
          text: "Hello",
        },
      ],
      hasMore: false,
    };
  });
  const result = await collectAttention(
    "owner",
    createScopedLogger("attention-test"),
  );
  expect(result.events).toEqual([]);
  expect(result.counts.messages).toBe(0);
  expect(Object.values(mocks.state.events)).toHaveLength(1);
  expect(Object.values(mocks.state.events)[0].readAt).toBe(now);
});

it("detects unread messages from the live feed when global search has not indexed them, without an open Messages tab", async () => {
  mocks.state.startedAt = now - 3_600_000;
  mocks.state.checkpoints.messages = now - 5000;
  mocks.messages.mockResolvedValue({
    items: [
      {
        id: "late-index",
        chatID: "chat",
        timestamp: new Date(now - 3 * 60_000).toISOString(),
        text: "New incoming",
        isUnread: true,
      },
    ],
    hasMore: false,
  });
  const result = await collectAttention(
    "owner",
    createScopedLogger("attention-test"),
  );
  expect(result.counts.messages).toBe(1);
  expect(result.events[0]).toMatchObject({
    tab: "messages",
    body: "New incoming",
  });
  expect(mocks.search).not.toHaveBeenCalled();
  const again = await collectAttention(
    "owner",
    createScopedLogger("attention-test"),
  );
  expect(again.counts.messages).toBe(1);
  mocks.state.events[result.events[0].id].readAt = now;
  expect(
    (await collectAttention("owner", createScopedLogger("attention-test")))
      .counts.messages,
  ).toBe(0);
});
it("checks all conversation pages and unread message pages", async () => {
  const chat = {
    id: "chat",
    title: "Sample chat",
    accountID: "whatsapp",
    network: "WhatsApp",
    type: "single",
    unreadCount: 1,
  };
  mocks.chats
    .mockResolvedValueOnce({
      items: [],
      hasMore: true,
      oldestCursor: "next-chats",
    })
    .mockResolvedValueOnce({ items: [chat], hasMore: false });
  mocks.messages
    .mockResolvedValueOnce({
      items: [
        {
          id: "outgoing",
          isSender: true,
          timestamp: new Date(now - 1000).toISOString(),
        },
      ],
      hasMore: true,
      oldestCursor: "next-messages",
    })
    .mockResolvedValueOnce({
      items: [
        {
          id: "incoming",
          chatID: "chat",
          timestamp: new Date(now - 2000).toISOString(),
          isUnread: true,
        },
      ],
      hasMore: false,
    });
  const result = await collectAttention(
    "owner",
    createScopedLogger("attention-test"),
  );
  expect(result.counts.messages).toBe(1);
  expect(mocks.chats.mock.calls[1][0].cursor).toBe("next-chats");
  expect(mocks.messages.mock.calls[1][1].cursor).toBe("next-messages");
});
it("excludes muted chats and already read conversations from live notification checks", async () => {
  const chat = {
    id: "chat",
    network: "WhatsApp",
    accountID: "whatsapp",
    type: "single",
  };
  mocks.chats.mockResolvedValue({
    items: [
      { ...chat, unreadCount: 1, isMuted: true },
      { ...chat, id: "read-chat", unreadCount: 0 },
    ],
    hasMore: false,
  });
  expect(
    (await collectAttention("owner", createScopedLogger("attention-test")))
      .counts.messages,
  ).toBe(0);
  expect(mocks.messages).not.toHaveBeenCalled();
});
it("keeps the message checkpoint on a failed live feed so the next poll catches up", async () => {
  mocks.state.checkpoints.messages = now - 30_000;
  mocks.messages.mockRejectedValue(new Error("Beeper unavailable"));
  const result = await collectAttention(
    "owner",
    createScopedLogger("attention-test"),
  );
  expect(result.errors).toContain(
    "Messages notification source is temporarily unavailable.",
  );
  expect(mocks.state.checkpoints.messages).toBe(now - 30_000);
});
