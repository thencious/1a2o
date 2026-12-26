// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationView } from "@inboxzero/mail-core/ports/mail-store";
import type { QuerySnapshot } from "@inboxzero/mail-core/queries";
import { useThread } from "./useThread";

const mail = vi.hoisted(() => ({
  client: {
    observeConversation: vi.fn(),
    ensureMessageContent: vi.fn(),
    requestSync: vi.fn(),
  },
}));

vi.mock("@inboxzero/mail-react/MailEngineProvider", () => ({
  useOptionalMailClient: () => mail.client,
}));
vi.mock("@/providers/EmailAccountProvider", () => ({
  useAccount: () => ({ emailAccountId: "account" }),
}));

describe("useThread", () => {
  it("keeps a loaded conversation during recovery without leaking it into another selection", async () => {
    let snapshot = readySnapshot(view());
    const listeners = new Set<() => void>();
    mail.client.observeConversation.mockImplementation(() => ({
      getSnapshot: () => snapshot,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      close: () => undefined,
    }));
    const { result, rerender } = renderHook(({ id }) => useThread({ id }), {
      initialProps: { id: "c-1" },
    });
    await waitFor(() => expect(result.current.data?.thread.id).toBe("c-1"));
    const loaded = result.current.data;
    act(() => {
      snapshot = {
        status: "loading",
        data: null,
        revision: null,
        refreshing: true,
        error: null,
      };
      for (const listener of listeners) listener();
    });
    expect(result.current.data).toBe(loaded);
    expect(result.current.isLoading).toBe(false);
    act(() => {
      snapshot = {
        status: "error",
        data: null,
        revision: null,
        refreshing: false,
        error: { code: "unavailable", retryable: true },
      };
      for (const listener of listeners) listener();
    });
    expect(result.current.data).toBe(loaded);
    rerender({ id: "c-2" });
    expect(result.current.data).toBeUndefined();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mail.client.ensureMessageContent.mockResolvedValue({ status: "scheduled" });
    mail.client.requestSync.mockResolvedValue({ status: "scheduled" });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("projects an engine conversation onto the reader thread", async () => {
    const snapshot = readySnapshot(view());
    mail.client.observeConversation.mockReturnValue(handle(snapshot));
    const { result } = renderHook(() =>
      useThread({ id: "c-1" }, { includeDrafts: true, localMail: true }),
    );
    await waitFor(() => expect(result.current.data?.thread.id).toBe("c-1"));
    expect(result.current.data?.thread.messages[0]?.textPlain).toBe("Hi there");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.localAvailability?.missingBodyIds.size).toBe(0);
  });

  it("requests missing bodies and reports them as unavailable", async () => {
    const conversation = view({
      messages: [
        message({
          content: { status: "not_requested" },
        }),
      ],
    });
    mail.client.observeConversation.mockReturnValue(
      handle(readySnapshot(conversation)),
    );
    const { result } = renderHook(() => useThread({ id: "c-1" }));
    await waitFor(() =>
      expect(result.current.localAvailability?.missingBodyIds.has("m-1")).toBe(
        true,
      ),
    );
    expect(mail.client.ensureMessageContent).toHaveBeenCalledWith({
      accountId: "account",
      messageId: "m-1",
    });
  });

  it("opens a missing body directly while the local download is still queued", async () => {
    const local = view({
      key: { accountId: "secondary", conversationId: "cold-body" },
      messages: [message({ content: { status: "not_requested" } })],
    });
    mail.client.observeConversation.mockReturnValue(
      handle(readySnapshot(local)),
    );
    const fetch = vi.fn(async () =>
      Response.json({
        thread: {
          id: "cold-body",
          messages: [
            {
              id: "m-1",
              subject: "Provider metadata",
              textHtml: "<p>Available now</p>",
              inline: [],
            },
          ],
        },
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() =>
      useThread(
        { id: "cold-body", emailAccountId: "secondary" },
        { foreground: true },
      ),
    );

    await waitFor(() =>
      expect(result.current.data?.thread.messages[0]).toMatchObject({
        subject: "Hello",
        textHtml: "<p>Available now</p>",
      }),
    );
    expect(result.current.localAvailability?.missingBodyIds.size).toBe(0);
    expect(fetch).toHaveBeenCalledWith(
      "/api/threads/cold-body",
      expect.objectContaining({
        headers: { "X-Email-Account-ID": "secondary" },
      }),
    );
  });

  it("loads an AI draft when the received message is already cached", async () => {
    const incoming = message();
    mail.client.observeConversation.mockReturnValue(
      handle(
        readySnapshot(
          view({
            key: { accountId: "account", conversationId: "reply-draft" },
            messages: [
              incoming,
              message({
                key: { accountId: "account", messageId: "draft-1" },
                metadata: {
                  ...incoming.metadata,
                  roles: ["draft"],
                  preview: "Draft preview",
                },
                content: { status: "not_requested" },
              }),
            ],
          }),
        ),
      ),
    );
    const fetch = vi.fn(async () =>
      Response.json({
        thread: {
          id: "reply-draft",
          messages: [
            {
              id: "draft-1",
              textHtml: "<p>Saved AI reply</p>",
              headers: { references: "<original>" },
              inline: [],
            },
          ],
        },
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() =>
      useThread(
        { id: "reply-draft" },
        { foreground: true, includeDrafts: true },
      ),
    );
    await waitFor(() =>
      expect(result.current.data?.thread.messages[1]).toMatchObject({
        id: "draft-1",
        textHtml: "<p>Saved AI reply</p>",
        headers: { references: "<original>" },
      }),
    );
    expect(result.current.localAvailability?.missingBodyIds.size).toBe(0);
    expect(fetch).toHaveBeenCalledWith(
      "/api/threads/reply-draft?includeDrafts=true",
      expect.any(Object),
    );
  });

  it("retries a missing draft body through the foreground provider request", async () => {
    const reference = message();
    mail.client.observeConversation.mockReturnValue(
      handle(
        readySnapshot(
          view({
            key: { accountId: "account", conversationId: "draft-retry" },
            messages: [
              message({
                metadata: { ...reference.metadata, roles: ["draft"] },
                content: { status: "not_requested" },
              }),
            ],
          }),
        ),
      ),
    );
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({
          thread: {
            id: "draft-retry",
            messages: [{ id: "m-1", textPlain: "Restored draft", inline: [] }],
          },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() =>
      useThread(
        { id: "draft-retry" },
        { foreground: true, includeDrafts: true },
      ),
    );
    await waitFor(() =>
      expect(result.current.localAvailability?.bodyLoadFailed).toBe(true),
    );
    await act(async () => {
      await result.current.mutate();
    });
    await waitFor(() =>
      expect(result.current.data?.thread.messages[0]?.textPlain).toBe(
        "Restored draft",
      ),
    );
    expect(result.current.localAvailability?.bodyLoadFailed).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("opens a conversation missing from the local store while preserving account scope", async () => {
    mail.client.observeConversation.mockImplementation((key) =>
      handle(readySnapshot(view({ key, messages: [] }))),
    );
    let releaseFirst!: (response: Response) => void;
    const fetch = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            releaseFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(
        Response.json({
          thread: {
            id: "cold-link",
            messages: [
              { id: "account-two-message", textPlain: "Second account" },
            ],
          },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    const { result, rerender } = renderHook(
      ({ emailAccountId }) =>
        useThread({ id: "cold-link", emailAccountId }, { foreground: true }),
      { initialProps: { emailAccountId: "first" } },
    );
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    rerender({ emailAccountId: "second" });
    await waitFor(() =>
      expect(result.current.data?.thread.messages[0]?.textPlain).toBe(
        "Second account",
      ),
    );
    await act(async () => {
      releaseFirst(
        Response.json({
          thread: {
            id: "cold-link",
            messages: [
              { id: "account-one-message", textPlain: "First account" },
            ],
          },
        }),
      );
    });
    expect(result.current.data?.thread.messages[0]?.textPlain).toBe(
      "Second account",
    );
  });

  it("never publishes the previous conversation after switching readers", async () => {
    mail.client.observeConversation.mockImplementation((key) =>
      handle(readySnapshot(view({ key }))),
    );
    const rendered: Array<{ requested: string; received?: string }> = [];
    const { rerender, result } = renderHook(
      ({ id }) => {
        const thread = useThread({ id });
        rendered.push({ requested: id, received: thread.data?.thread.id });
        return thread;
      },
      { initialProps: { id: "c-1" } },
    );
    await waitFor(() => expect(result.current.data?.thread.id).toBe("c-1"));
    rerender({ id: "c-2" });
    await waitFor(() => expect(result.current.data?.thread.id).toBe("c-2"));
    expect(
      rendered.filter(
        ({ requested, received }) => received && requested !== received,
      ),
    ).toEqual([]);
  });

  it("keeps the reader thread when a republished view has the same messages", async () => {
    let snapshot = readySnapshot(view());
    const listeners = new Set<() => void>();
    mail.client.observeConversation.mockReturnValue({
      getSnapshot: () => snapshot,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      close: () => undefined,
    });
    const publish = (next: ConversationView) => {
      snapshot = readySnapshot(next);
      for (const listener of listeners) listener();
    };
    const { result } = renderHook(() => useThread({ id: "c-1" }));
    await waitFor(() => expect(result.current.data?.thread.id).toBe("c-1"));
    const loaded = result.current.data;

    act(() => publish(view({ coverage: [] })));
    expect(result.current.data).toBe(loaded);

    act(() =>
      publish(view({ messages: [message({ pendingOperationIds: ["op"] })] })),
    );
    expect(result.current.data).not.toBe(loaded);
  });

  it("shows a queued send that arrives with the same synced messages", async () => {
    let snapshot = readySnapshot(view());
    const listeners = new Set<() => void>();
    mail.client.observeConversation.mockReturnValue({
      getSnapshot: () => snapshot,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      close: () => undefined,
    });
    const { result } = renderHook(() => useThread({ id: "c-1" }));
    await waitFor(() => expect(result.current.data?.thread.id).toBe("c-1"));

    act(() => {
      snapshot = readySnapshot(
        view({
          outgoing: [
            {
              operationId: "send-1",
              status: "queued",
              metadata: { ...message().metadata, roles: ["sent"] },
              html: "<p>On my way</p>",
            },
          ],
        }),
      );
      for (const listener of listeners) listener();
    });

    expect(
      result.current.localAvailability?.outgoing.map(({ message }) => [
        message.id,
        message.textHtml,
      ]),
    ).toEqual([["outgoing:send-1", "<p>On my way</p>"]]);
  });

  it("keeps prior pages through a slow next read, uses bounded requests, and stops at the real end", () => {
    const listeners = new Set<() => void>();
    const pages = new Map<string | null, QuerySnapshot<ConversationView>>();
    for (let page = 0; page < 3; page++) {
      const start = page * 50;
      const messages = Array.from({ length: page === 2 ? 2 : 50 }, (_, i) =>
        message({
          key: { accountId: "account", messageId: `m-${start + i + 1}` },
        }),
      );
      pages.set(
        start ? `m-${start}` : null,
        readySnapshot(
          view({ messages, nextPage: page < 2 ? `m-${start + 50}` : null }),
        ),
      );
    }
    const second = pages.get("m-50")!;
    pages.set("m-50", {
      ...second,
      status: "loading",
      refreshing: true,
      data: null,
    });
    const closed = vi.fn();
    mail.client.observeConversation.mockImplementation(
      (_, { after, pageSize }) => {
        expect(pageSize).toBeLessThanOrEqual(100);
        return {
          getSnapshot: () => pages.get(after),
          subscribe: (fn: () => void) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
          },
          close: closed,
        };
      },
    );
    const { result, unmount } = renderHook(() => useThread({ id: "c-1" }));
    act(() => {
      result.current.localAvailability?.loadMore();
      result.current.localAvailability?.loadMore();
    });
    expect(result.current.data?.thread.messages).toHaveLength(50);
    expect(result.current.localAvailability?.loadingMore).toBe(true);
    act(() => {
      pages.set("m-50", second);
      for (const fn of listeners) fn();
    });
    expect(result.current.data?.thread.messages).toHaveLength(100);
    act(() => {
      result.current.localAvailability?.loadMore();
    });
    expect(result.current.data?.thread.messages.map((m) => m.id)).toEqual(
      Array.from({ length: 102 }, (_, i) => `m-${i + 1}`),
    );
    expect(result.current.localAvailability?.nextPage).toBeNull();
    act(() => {
      result.current.localAvailability?.loadMore();
    });
    expect(mail.client.observeConversation).toHaveBeenCalledTimes(3);
    unmount();
    expect(closed).toHaveBeenCalledTimes(3);
    expect(listeners.size).toBe(0);
  });

  it("does not load a reader without a thread id", () => {
    const { result } = renderHook(() => useThread({ id: null }));
    expect(result.current.data).toBeUndefined();
    expect(result.current.isLoading).toBe(false);
    expect(mail.client.observeConversation).not.toHaveBeenCalled();
  });

  it("surfaces a reader error the thread view can display", async () => {
    mail.client.observeConversation.mockReturnValue(
      handle({
        status: "error",
        revision: null,
        data: null,
        refreshing: false,
        error: { code: "not_found", retryable: false },
      }),
    );
    const { result } = renderHook(() => useThread({ id: "c-missing" }));
    await waitFor(() =>
      expect(result.current.error).toEqual({
        error: "This conversation isn't available yet.",
        info: { error: "This conversation isn't available yet." },
      }),
    );
    expect(result.current.isLoading).toBe(false);
  });
});

function handle(snapshot: QuerySnapshot<ConversationView>) {
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listener();
      return () => undefined;
    },
    close: () => undefined,
  };
}

function readySnapshot(
  data: ConversationView,
): QuerySnapshot<ConversationView> {
  return {
    status: "ready",
    revision: { databaseEpoch: "epoch", sequence: 1 },
    data,
    refreshing: false,
    error: null,
  };
}

function view(overrides: Partial<ConversationView> = {}): ConversationView {
  return {
    key: { accountId: "account", conversationId: "c-1" },
    messages: [message()],
    nextPage: null,
    coverage: [
      {
        accountId: "account",
        scopeId: "account",
        metadata: "complete",
        content: "partial",
        indexedContent: "partial",
        lastCompletedSyncAtMs: 1,
      },
    ],
    ...overrides,
  };
}

function message(
  overrides: Partial<ConversationView["messages"][number]> = {},
): ConversationView["messages"][number] {
  return {
    key: { accountId: "account", messageId: "m-1" },
    metadata: {
      subject: "Hello",
      preview: "Hi there",
      from: "Ada <ada@example.com>",
      to: ["user@example.com"],
      cc: [],
      receivedAtMs: 1_700_000_000_000,
      read: false,
      starred: false,
      folderId: null,
      labelIds: [],
      categoryIds: [],
      roles: ["inbox"],
      hasAttachments: false,
    },
    content: {
      status: "available",
      html: null,
      text: "Hi there",
      attachments: [],
      isMeetingInvitation: false,
    },
    pendingOperationIds: [],
    ...overrides,
  };
}
