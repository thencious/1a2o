import { beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/utils/__mocks__/prisma";
import { sendMessage, writableBeeperChat } from "@/utils/beeper/service";
import { createScopedLogger } from "@/utils/logger";
import {
  processDueScheduledMessages,
  cancelScheduledMessage,
  scheduleConversationMessage,
  sendScheduledMessageNow,
  updateScheduledMessage,
} from "./scheduled";

vi.mock("@/utils/prisma");
vi.mock("@/utils/beeper/connection", () => ({ assertBeeperOwner: vi.fn() }));
vi.mock("@/utils/beeper/service", () => ({
  writableBeeperChat: vi.fn(),
  sendMessage: vi.fn(),
}));

const id = "518379c1-ebaa-484f-922c-8157e58589d8";
const sendAt = new Date("2099-11-25T15:00:00Z");
const message = {
  id,
  userId: "owner",
  chatId: "conversation",
  text: "whatsup",
  sendAt,
  nextAttemptAt: sendAt,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  timezone: "America/Los_Angeles",
  status: "PENDING",
};
const logger = createScopedLogger("scheduled-message-test");

describe("scheduled conversation messages", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("cancels a rule-selected delivery only when its chat, owner and revision still match", async () => {
    const selection = {
      chatId: message.chatId,
      revision: message.updatedAt.toISOString(),
    };
    prisma.scheduledMessage.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      cancelScheduledMessage("owner", id, selection),
    ).rejects.toThrow(/no longer/);
    expect(prisma.scheduledMessage.updateMany).toHaveBeenCalledWith({
      where: {
        id,
        userId: "owner",
        chatId: message.chatId,
        updatedAt: message.updatedAt,
        status: { in: ["PENDING", "FAILED"] },
      },
      data: { status: "CANCELED" },
    });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("keeps an explicit future command queued with its original chat and text", async () => {
    prisma.scheduledMessage.findFirst.mockResolvedValue(null);
    prisma.scheduledMessage.upsert.mockResolvedValue(message as never);
    const result = await scheduleConversationMessage({
      ...message,
      localTime: "2099-11-25T07:00",
    });
    expect(result.sendAt).toEqual(sendAt);
    expect(writableBeeperChat).toHaveBeenCalledWith("owner", "conversation");
    expect(prisma.scheduledMessage.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          chatId: "conversation",
          text: "whatsup",
          sendAt,
          nextAttemptAt: sendAt,
        }),
      }),
    );
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("computes elapsed delays on confirmation and reuses the original queue entry on retry", async () => {
    const now = Date.parse("2026-11-01T08:30:00Z");
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const input = {
        id,
        userId: "owner",
        chatId: "conversation",
        text: "Later",
        timezone: "America/Los_Angeles",
        delayMinutes: 90,
      };
      const sendAt = new Date("2026-11-01T10:00:00Z");
      const saved = { ...input, sendAt, status: "PENDING" };
      prisma.scheduledMessage.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(saved as never);
      prisma.scheduledMessage.upsert.mockResolvedValue(saved as never);
      expect((await scheduleConversationMessage(input)).sendAt).toEqual(sendAt);
      expect(prisma.scheduledMessage.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ sendAt, nextAttemptAt: sendAt }),
        }),
      );
      clock.mockReturnValue(now + 60_000);
      expect((await scheduleConversationMessage(input)).sendAt).toEqual(sendAt);
      expect(prisma.scheduledMessage.upsert).toHaveBeenCalledTimes(1);
      expect(sendMessage).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it("sends to the original conversation only after the worker claims it", async () => {
    prisma.scheduledMessage.findMany.mockResolvedValue([message] as never);
    prisma.scheduledMessage.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(processDueScheduledMessages("owner", logger)).resolves.toEqual(
      { submitted: 0 },
    );
    expect(sendMessage).not.toHaveBeenCalled();

    prisma.scheduledMessage.updateMany.mockResolvedValue({ count: 1 });
    await expect(processDueScheduledMessages("owner", logger)).resolves.toEqual(
      { submitted: 1 },
    );
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith("owner", {
      chatId: "conversation",
      requestId: id,
      text: "whatsup",
    });
    expect(prisma.scheduledMessage.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ updatedAt: message.updatedAt }),
        data: expect.objectContaining({ status: "SENDING" }),
      }),
    );
    expect(prisma.scheduledMessage.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: { status: "SUBMITTED", failure: null },
      }),
    );
  });

  it("edits just the text without changing the send instant or moving other messages", async () => {
    const saved = { ...message, text: "New wording" };
    prisma.scheduledMessage.updateManyAndReturn.mockResolvedValue([
      saved,
    ] as never);
    const result = await updateScheduledMessage({
      ...message,
      revision: message.updatedAt.toISOString(),
      text: saved.text,
    });
    expect(result.sendAt).toEqual(sendAt);
    expect(prisma.scheduledMessage.updateManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id,
          userId: "owner",
          chatId: "conversation",
          status: "PENDING",
          updatedAt: message.updatedAt,
        },
        data: { text: saved.text },
      }),
    );
  });

  it("changes the send time and lease together, and rejects a stale edit", async () => {
    const input = {
      ...message,
      revision: message.updatedAt.toISOString(),
      when: { localTime: "2099-11-25T09:15" },
    };
    const updatedTime = new Date("2099-11-25T17:15:00Z");
    prisma.scheduledMessage.updateManyAndReturn
      .mockResolvedValueOnce([{ ...message, sendAt: updatedTime }] as never)
      .mockResolvedValueOnce([]);
    expect((await updateScheduledMessage(input)).sendAt).toEqual(updatedTime);
    expect(prisma.scheduledMessage.updateManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          text: message.text,
          sendAt: updatedTime,
          nextAttemptAt: updatedTime,
          timezone: message.timezone,
        },
      }),
    );
    await expect(updateScheduledMessage(input)).rejects.toThrow(
      "This message changed or has started sending.",
    );
  });

  it("makes a future message due and sends it with its original receipt ID only after claiming it", async () => {
    prisma.scheduledMessage.findFirst.mockResolvedValue(message as never);
    prisma.scheduledMessage.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      sendScheduledMessageNow(
        "owner",
        id,
        message.updatedAt.toISOString(),
        logger,
      ),
    ).rejects.toThrow("started sending");
    expect(sendMessage).not.toHaveBeenCalled();
    prisma.scheduledMessage.updateMany.mockResolvedValue({ count: 1 });
    await expect(
      sendScheduledMessageNow(
        "owner",
        id,
        message.updatedAt.toISOString(),
        logger,
      ),
    ).resolves.toEqual({ result: "submitted" });
    expect(prisma.scheduledMessage.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "PENDING",
          updatedAt: message.updatedAt,
        }),
        data: expect.objectContaining({
          status: "SENDING",
          sendAt: expect.any(Date),
        }),
      }),
    );
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith("owner", {
      chatId: message.chatId,
      requestId: id,
      text: message.text,
    });
  });
});
