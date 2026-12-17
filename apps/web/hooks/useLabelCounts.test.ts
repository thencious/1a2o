// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MailboxCountsView } from "@inboxzero/mail-core/queries";
import { useLabelCounts } from "./useLabelCounts";

const engine = vi.hoisted(() => {
  let listener: (() => void) | undefined;
  let data: MailboxCountsView | null = null;
  const client = {
    observeMailboxCounts: vi.fn(() => ({
      getSnapshot: () => ({ status: data ? "ready" : "loading", data }),
      subscribe(callback: () => void) {
        listener = callback;
        return () => {
          listener = undefined;
        };
      },
      close() {},
    })),
  };
  return {
    client,
    publish(value: MailboxCountsView | null) {
      data = value;
      listener?.();
    },
  };
});

vi.mock("@inboxzero/mail-react/MailEngineProvider", () => ({
  useOptionalMailClient: () => engine.client,
}));
vi.mock("@/hooks/useHiddenDraftMessageIds", () => {
  const empty: string[] = [];
  return { useHiddenDraftMessageIds: () => empty };
});

afterEach(() => {
  cleanup();
  engine.publish(null);
  localStorage.clear();
  vi.clearAllMocks();
});

describe("mail folder counts", () => {
  it("carries confirmed counts through a sidebar remount and accepts a real zero", () => {
    const mail = mountCounts(["a", "b"]);
    publishTrash(7);
    mail.unmount();
    engine.publish(null);

    const messages = mountCounts(["b", "a"]);
    expect(messages.result.current.countsById.get("TRASH")?.total).toBe(7);
    expect(messages.result.current.countsById.get("DRAFT")?.total).toBe(3);
    act(() => engine.publish({ counts: [] }));
    expect(messages.result.current.countsById.get("TRASH")?.total).toBe(7);
    publishTrash(0);
    act(() => engine.publish(null));
    expect(messages.result.current.countsById.get("TRASH")?.total).toBe(0);
    messages.unmount();
    expect(
      mountCounts(["a", "b"]).result.current.countsById.get("TRASH")?.total,
    ).toBe(0);
  });

  it("never carries an all-account total into an individual or unresolved mailbox", () => {
    const counts = mountCounts(["c", "d"]);
    publishTrash(4);
    act(() => engine.publish(null));
    counts.rerender(["d", "c"]);
    expect(engine.client.observeMailboxCounts).toHaveBeenCalledTimes(1);
    counts.rerender(["c"]);
    expect(counts.result.current.countsById.has("TRASH")).toBe(false);
    counts.rerender([]);
    expect(counts.result.current.countsById.size).toBe(0);
    expect(engine.client.observeMailboxCounts).toHaveBeenCalledTimes(2);
  });
});

function mountCounts(accountIds: string[]) {
  return renderHook(
    (ids: string[]) =>
      useLabelCounts({
        emailAccountId: "a",
        accountIds: ids,
        labels: [],
        folders: [],
      }),
    { initialProps: accountIds },
  );
}

function publishTrash(total: number) {
  act(() =>
    engine.publish({
      counts: [
        { id: "TRASH", matchingConversations: total, unreadConversations: 0 },
        { id: "DRAFT", matchingConversations: 3, unreadConversations: 0 },
      ],
    }),
  );
}
