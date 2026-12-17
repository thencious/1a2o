import { describe, expect, it } from "vitest";
import {
  mergeMessageOutbox,
  stageOutgoingHistory,
  applySendReceipt,
  applyReadReceiptPositions,
  messageDelivery,
  type OutgoingMessage,
} from "./message-delivery";
import type { ChatMessage } from "./types";

function message(id: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id,
    chatId: "chat",
    sender: "You",
    text: "Hello",
    time: "2026-10-31T10:00:00Z",
    outgoing: true,
    deleted: false,
    attachments: [],
    ...extra,
  };
}

describe("message delivery", () => {
  it("applies recipient read positions to older messages, not newer ones or other chats", () => {
    const rows = applyReadReceiptPositions([
      message("newer", { time: "2026-10-31T10:03:00Z", readReceipts: true }),
      message("marker", {
        time: "2026-10-31T10:02:00Z",
        readReceipts: true,
        seen: { recipient: "2026-10-31T11:00:00Z" },
      }),
      message("older", { time: "2026-10-31T10:01:00Z", readReceipts: true }),
      message("other-chat", { chatId: "another", readReceipts: true }),
    ]);
    expect(rows.map(messageDelivery)).toEqual(["sent", "read", "read", "sent"]);
  });
  it("uses recipient markers on incoming messages, but never our scalar incoming read state", () => {
    const older = message("older", { readReceipts: true });
    const incoming = message("incoming", {
      outgoing: false,
      time: "2026-10-31T10:01:00Z",
      readReceipts: true,
    });
    expect(
      messageDelivery(
        applyReadReceiptPositions([older, { ...incoming, seen: true }])[0],
      ),
    ).toBe("sent");
    expect(
      messageDelivery(
        applyReadReceiptPositions([older, { ...incoming, seen: {} }])[0],
      ),
    ).toBe("sent");
    expect(
      messageDelivery(
        applyReadReceiptPositions([
          older,
          { ...incoming, seen: { recipient: true } },
        ])[0],
      ),
    ).toBe("read");
  });
  it("does not promote pending, failed, or unsupported messages to read", () => {
    const rows = applyReadReceiptPositions([
      message("pending", { status: "PENDING", seen: true, readReceipts: true }),
      message("failed", { status: "FAIL_PERMANENT", readReceipts: true }),
      message("unsupported", { readReceipts: false }),
      message("marker", {
        time: "2026-10-31T10:02:00Z",
        readReceipts: true,
        seen: true,
      }),
    ]);
    expect(rows.map(messageDelivery)).toEqual([
      "pending",
      "failed",
      "sent",
      "read",
    ]);
  });
  it.each([
    true,
    "2026-10-31T10:01:00Z",
    { a: false, b: true },
  ])("uses positive read receipts: %j", (seen) => {
    expect(messageDelivery(message("id", { seen, readReceipts: true }))).toBe(
      "read",
    );
  });
  it.each<ChatMessage["seen"]>([
    undefined,
    false,
    "",
    "false",
    {},
    { a: false, b: "" },
  ])("does not invent a read receipt: %j", (seen) => {
    expect(
      messageDelivery(
        message("id", { status: "SUCCESS", seen, readReceipts: true }),
      ),
    ).toBe("sent");
  });
  it.each([
    false,
    undefined,
  ])("ignores seen flags when the app does not explicitly support read receipts: %s", (readReceipts) => {
    expect(
      messageDelivery(
        message("id", { status: "SUCCESS", seen: true, readReceipts }),
      ),
    ).toBe("sent");
  });
  it("keeps pending and failed delivery distinct from sent", () => {
    expect(messageDelivery(message("id", { status: "PENDING" }))).toBe(
      "pending",
    );
    expect(
      messageDelivery(message("id", { status: "FAIL_RETRIABLE", seen: true })),
    ).toBe("failed");
  });
  it("replaces pending and final IDs in place without deduplicating repeated text", () => {
    const local: OutgoingMessage = {
      requestId: "request",
      message: message("local", { status: "PENDING" }),
      pendingId: "pending",
    };
    expect(mergeMessageOutbox([], [local])).toHaveLength(1);
    expect(mergeMessageOutbox([message("pending")], [local])).toMatchObject([
      { id: "pending", renderKey: "outgoing:request" },
    ]);
    local.message = message("final", { status: "SUCCESS" });
    const result = mergeMessageOutbox(
      [message("final", { seen: true }), message("another")],
      [local],
    );
    expect(result).toHaveLength(2);
    expect(result.find((item) => item.id === "final")).toMatchObject({
      renderKey: "outgoing:request",
      seen: true,
    });
  });
  it("keeps the message and attachment visible when submission is unconfirmed", () => {
    const result = mergeMessageOutbox(
      [],
      [
        {
          requestId: "r",
          message: message("local"),
          error: "Unconfirmed",
          attachmentName: "photo.jpg",
        },
      ],
    );
    expect(result[0]).toMatchObject({
      text: "Hello",
      attachmentName: "photo.jpg",
      error: "Unconfirmed",
    });
  });
});

it("renders one bubble when history wins the race against both acknowledgement and receipt", () => {
  const local: OutgoingMessage = {
    requestId: "r",
    message: message("local:r", { status: "PENDING" }),
  };
  const previous = [message("older-identical")];
  const fresh = stageOutgoingHistory(
    previous,
    [message("final"), message("incoming", { outgoing: false })],
    [local],
  );
  const history = [...previous, ...fresh];
  const ids = () =>
    mergeMessageOutbox(history, [local])
      .map((m) => m.renderKey)
      .sort();
  const expected = [
    "chat:older-identical",
    "chat:incoming",
    "outgoing:r",
  ].sort();
  expect(ids()).toEqual(expected);
  local.pendingId = "temporary";
  expect(ids()).toEqual(expected);
  Object.assign(
    local,
    applySendReceipt(local, message("final", { status: "SUCCESS" })),
  );
  expect(ids()).toEqual(expected);
});
it("reconciles a transaction before acknowledgement, keeping incoming and repeated sends independent", () => {
  const entries = ["a", "b"].map((requestId) => ({
    requestId,
    message: message(`local:${requestId}`, { status: "PENDING" }),
  }));
  const rows = mergeMessageOutbox(
    [
      message("A", { transactionId: "a" }),
      message("B", { transactionId: "b" }),
      message("another-device"),
    ],
    entries,
  );
  expect(rows).toHaveLength(3);
  expect(rows.find((m) => m.id === "B")?.renderKey).toBe("outgoing:b");
});
it("retires every observed provider alias even when the provider routes a send into a member chat", () => {
  const local = {
    requestId: "r",
    pendingId: "temp",
    receiptChatId: "member",
    message: message("local:r", { chatId: "combined", status: "PENDING" }),
  };
  const received = applySendReceipt(
    local,
    message("intermediate", { chatId: "member", status: "PENDING" }),
  );
  const final = applySendReceipt(
    received,
    message("final", { chatId: "member", status: "SUCCESS" }),
  );
  const history = ["temp", "intermediate", "final"].map((id) =>
    message(id, { chatId: "member" }),
  );
  const merged = mergeMessageOutbox(
    [...history, message("temp", { chatId: "other" })],
    [final],
  );
  expect(merged.map((m) => m.id).sort()).toEqual(["final", "temp"]);
});

it("releases unrelated outgoing history after a causally newer receipt, even if delivery is pending", () => {
  const entry = {
    requestId: "r",
    pendingId: "temporary",
    message: message("local:r", { status: "PENDING" }),
  };
  const rows = stageOutgoingHistory(
    [],
    [message("from-second-device")],
    [entry],
  );
  const pending = message("provider-message", { status: "PENDING" });
  expect(
    mergeMessageOutbox(rows, [
      applySendReceipt(entry, pending, rows[0].observedAt! - 1),
    ]),
  ).toHaveLength(1);
  expect(
    mergeMessageOutbox(rows, [
      applySendReceipt(entry, pending, rows[0].observedAt! + 1),
    ]),
  ).toHaveLength(2);
});
