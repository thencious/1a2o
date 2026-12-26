// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMessageHistory } from "@/hooks/useMessageHistory";
import { useMessageOutbox } from "./useMessageOutbox";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/utils/actions/beeper", () => ({ sendBeeperMessageAction: send }));
vi.mock("@/utils/error", () => ({
  getActionErrorMessage: (result: { serverError?: string }) =>
    result.serverError || "Unconfirmed",
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
});
afterEach(() => vi.unstubAllGlobals());

function wrapper() {
  const cache = new Map();
  return ({ children }: { children: ReactNode }) => (
    <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}>
      {children}
    </SWRConfig>
  );
}

describe("message outbox", () => {
  it("refreshes only the thread when opening a conversation with a global fetcher", async () => {
    const fetcher = vi.fn();
    const read = vi.fn().mockResolvedValue({ items: [], hasMore: false });
    const cache = new Map();
    const view = renderHook(
      () => {
        useMessageOutbox("cached", () => {});
        return useMessageHistory("/thread?id=cached", "cached", read);
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <SWRConfig value={{ provider: () => cache, fetcher }}>
            {children}
          </SWRConfig>
        ),
      },
    );
    await waitFor(() => expect(view.result.current.history?.items).toEqual([]));
    expect(read).toHaveBeenCalledOnce();
    expect(fetcher).not.toHaveBeenCalled();
    view.unmount();
  });

  it("keeps a stable snapshot as the composer rerenders without new deliveries", () => {
    const view = renderHook(() => useMessageOutbox("typing", () => {}), {
      wrapper: wrapper(),
    });
    const snapshot = view.result.current.outbox;
    view.rerender();
    expect(view.result.current.outbox).toBe(snapshot);
    view.unmount();
  });

  it("keeps readable mention text in the immediate bubble and passes the selected participant to the send action", async () => {
    send.mockResolvedValue({
      data: { pendingMessageID: "pending", chatID: "mention-chat" },
    });
    const view = renderHook(() => useMessageOutbox("mention-chat", () => {}), {
      wrapper: wrapper(),
    });
    const mentions = [
      { userId: "@whatsapp_123:beeper.com", label: "Alex", start: 3, end: 8 },
    ];
    act(() => view.result.current.submit("Hi @Alex", [], null, mentions));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0][0]).toMatchObject({ text: "Hi @Alex", mentions });
    expect(view.result.current.outbox[0].message.text).toBe("Hi @Alex");
  });
  it("shows each bubble before network completion and queues sends without blocking typing", async () => {
    let finish!: (value: unknown) => void;
    send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    send.mockResolvedValueOnce({
      data: { pendingMessageID: "pending-2", chatID: "chat" },
    });
    const submitted = vi.fn();
    const view = renderHook(() => useMessageOutbox("chat", submitted), {
      wrapper: wrapper(),
    });
    act(() => {
      view.result.current.submit("First", []);
      view.result.current.submit("Second", []);
    });
    await waitFor(() =>
      expect(
        view.result.current.outbox.map((entry) => entry.message.text),
      ).toEqual(["First", "Second"]),
    );
    expect(
      view.result.current.outbox.every(
        (entry) => entry.message.status === "PENDING",
      ),
    ).toBe(true);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await act(async () =>
      finish({ data: { pendingMessageID: "pending-1", chatID: "chat" } }),
    );
    await waitFor(() => expect(submitted).toHaveBeenCalledTimes(2));
    expect(send.mock.calls.map(([input]) => input.text)).toEqual([
      "First",
      "Second",
    ]);
    expect(
      new Set(send.mock.calls.map(([input]) => input.requestId)).size,
    ).toBe(2);
    expect(view.result.current.outbox.map((entry) => entry.pendingId)).toEqual([
      "pending-1",
      "pending-2",
    ]);
  });

  it("queues files in selection order and keeps individual results when one fails", async () => {
    let finish!: (value: unknown) => void;
    send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    send.mockRejectedValueOnce(new Error("Upload failed"));
    send.mockResolvedValueOnce({
      data: { pendingMessageID: "third", chatID: "file-batch" },
    });
    const view = renderHook(() => useMessageOutbox("file-batch", vi.fn()), {
      wrapper: wrapper(),
    });
    const files = [
      new File(["photo"], "photo.png", { type: "image/png" }),
      new File(["report"], "report.pdf", { type: "application/pdf" }),
      new File(["receipt"], "receipt.csv", { type: "text/csv" }),
    ];
    act(() =>
      view.result.current.submit("Here they are", files, {
        id: "original",
        sender: "Alex",
        text: "Can you send these?",
      }),
    );
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(
      view.result.current.outbox.map((entry) => entry.attachmentName),
    ).toEqual(files.map((file) => file.name));
    await act(async () =>
      finish({ data: { pendingMessageID: "first", chatID: "file-batch" } }),
    );
    await waitFor(() =>
      expect(
        view.result.current.outbox.map((entry) => entry.pendingId),
      ).toEqual(["first", undefined, "third"]),
    );
    const requests = send.mock.calls.map(([input]) => input);
    expect(requests.map((input) => input.attachment.name)).toEqual(
      files.map((file) => file.name),
    );
    expect(requests.map((input) => input.text)).toEqual([
      "Here they are",
      "",
      "",
    ]);
    expect(requests.map((input) => input.replyToMessageId)).toEqual([
      "original",
      undefined,
      undefined,
    ]);
    expect(view.result.current.outbox[1].error).toBe("Upload failed");
    expect(new Set(requests.map((input) => input.requestId)).size).toBe(3);
  });

  it("retains unconfirmed content when navigating away and never retries automatically", async () => {
    send.mockRejectedValueOnce(new Error("Connection lost"));
    const Wrapper = wrapper();
    const first = renderHook(() => useMessageOutbox("failed-chat", vi.fn()), {
      wrapper: Wrapper,
    });
    act(() => first.result.current.submit("Keep my message", []));
    await waitFor(() =>
      expect(first.result.current.outbox[0]?.error).toBe("Connection lost"),
    );
    first.unmount();
    const reopened = renderHook(
      () => useMessageOutbox("failed-chat", vi.fn()),
      { wrapper: Wrapper },
    );
    expect(reopened.result.current.outbox[0]).toMatchObject({
      message: { text: "Keep my message" },
      error: "Connection lost",
    });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
