import { beforeEach, expect, it, vi } from "vitest";
import { createScopedLogger } from "@/utils/logger";
import { runAppFunction, functionCatalog } from "./operation-service";
import { zenroRegistry } from "@/utils/ai/assistant/zenro-registry";
import { scheduleEmail } from "@/utils/scheduled-email/service";
import {
  findScheduledMessage,
  listScheduledMessages,
  updateScheduledMessage,
  cancelScheduledMessage,
  sendScheduledMessageNow,
} from "@/utils/messages/scheduled";
import { combineDirectoryContacts } from "@/utils/contacts/manual-combine";
import { combineConversations } from "@/utils/messages/combine-conversations";
import { respondToCalendarInvitation } from "@/utils/calendar/invitations/service";
import { ruleMailbox } from "./mail-target";

vi.mock("server-only", () => ({}));
const provider = vi.hoisted(() => ({
  markReadThread: vi.fn(),
  getMessage: vi.fn(),
  unarchiveThread: vi.fn(),
  untrashThread: vi.fn(),
}));
vi.mock("./mail-target", () => ({
  ruleMailbox: vi.fn(),
  mailboxProvider: vi.fn(async () => provider),
}));
vi.mock("@/utils/messages/scheduled", () => ({
  findScheduledMessage: vi.fn(),
  listScheduledMessages: vi.fn(),
  updateScheduledMessage: vi.fn(),
  cancelScheduledMessage: vi.fn(),
  sendScheduledMessageNow: vi.fn(),
}));
vi.mock("@/utils/contacts/manual-combine", () => ({
  combineDirectoryContacts: vi.fn(),
}));
vi.mock("@/utils/messages/combine-conversations", async (original) => ({
  ...(await original<
    typeof import("@/utils/messages/combine-conversations")
  >()),
  combineConversations: vi.fn(),
}));
vi.mock("@/utils/scheduled-email/service", () => ({ scheduleEmail: vi.fn() }));
vi.mock("@/utils/calendar/invitations/service", () => ({
  respondToCalendarInvitation: vi.fn(),
}));
const logger = createScopedLogger("test-app-functions");
const user = "test-owner";
const event = {
  id: "source",
  title: "Subject",
  text: "Hello <name>\nSecond",
  mailboxId: "my-account",
  messageId: "selected",
  chatId: "my-chat",
  timezone: "Asia/Shanghai",
  requestId: crypto.randomUUID(),
};
const scheduled = {
  id: crypto.randomUUID(),
  text: "Original text",
  sendAt: new Date("2098-01-05T09:00:00.000Z"),
  status: "PENDING" as const,
  timezone: "Asia/Shanghai",
  failure: null,
  updatedAt: new Date("2026-02-03T12:00:00.000Z"),
};
const mail = { emailAccountId: "{mailboxId}", messageId: "{messageId}" };
const address = {
  chatId: "{chatId}",
  id: "{result.items.0.id}",
  revision: "{result.items.0.revision}",
};
const run = (name: string, input: unknown, previous?: unknown) =>
  runAppFunction(
    user,
    {
      kind: "general.operation",
      approved: true,
      operation: { name, input: JSON.stringify(input) },
    },
    { ...event, steps: previous ? [previous] : [] },
    logger,
  );
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ruleMailbox).mockResolvedValue({
    id: "my-account",
    account: { provider: "google" },
    userId: user,
    email: "test@example.org",
  });
  vi.mocked(listScheduledMessages).mockResolvedValue([scheduled]);
  vi.mocked(findScheduledMessage).mockResolvedValue(scheduled);
  vi.mocked(updateScheduledMessage).mockResolvedValue(scheduled);
  provider.getMessage.mockResolvedValue({ id: "selected", threadId: "thread" });
});
it("keeps extra manual controls scoped to reviewed rules", () => {
  const all = functionCatalog(user, logger);
  const chat = zenroRegistry(user, logger);
  for (const key of [
    "contacts.combine",
    "messages.updateScheduled",
    "mail.schedule",
    "mail.respondToInvitation",
  ]) {
    expect(all.find((f) => f.name === key)?.writes).toBe(true);
    expect(chat[key]).toBeUndefined();
  }
  expect(
    all.every((f) => !f.name.endsWith(".save") || f.name === "contacts.save"),
  ).toBe(true);
});
it("passes a schedule lookup to edit and cancel with the correct chat, owner and revision", async () => {
  const { value } = await run("messages.scheduled", { chatId: "{chatId}" });
  await run(
    "messages.updateScheduled",
    { ...address, localTime: "2098-01-07T10:25", timezone: "{timezone}" },
    value,
  );
  expect(updateScheduledMessage).toHaveBeenCalledWith({
    chatId: "my-chat",
    text: "Original text",
    id: scheduled.id,
    userId: user,
    revision: scheduled.updatedAt.toISOString(),
    timezone: "Asia/Shanghai",
    when: { localTime: "2098-01-07T10:25" },
  });
  await run("messages.cancelScheduled", address, value);
  expect(cancelScheduledMessage).toHaveBeenCalledWith(
    user,
    scheduled.id,
    expect.objectContaining({
      chatId: "my-chat",
      revision: scheduled.updatedAt.toISOString(),
    }),
  );
  expect(sendScheduledMessageNow).not.toHaveBeenCalled();
});
it("refuses to edit or send a scheduled message after a concurrent change", async () => {
  const { value } = await run("messages.scheduled", { chatId: "{chatId}" });
  vi.mocked(findScheduledMessage).mockResolvedValue({
    ...scheduled,
    updatedAt: new Date("2026-03-01T10:00:00Z"),
  });
  await expect(
    run(
      "messages.updateScheduled",
      { ...address, timezone: "{timezone}", text: "Changed" },
      value,
    ),
  ).rejects.toThrow(/changed/);
  await expect(
    run("messages.sendScheduledNow", address, value),
  ).rejects.toThrow(/changed/);
  expect(updateScheduledMessage).not.toHaveBeenCalled();
  expect(sendScheduledMessageNow).not.toHaveBeenCalled();
});
it("never reports a failed message submission as a send", async () => {
  const { value } = await run("messages.scheduled", { chatId: "{chatId}" });
  vi.mocked(sendScheduledMessageNow).mockResolvedValue({ result: "failed" });
  await expect(
    run("messages.sendScheduledNow", address, value),
  ).rejects.toThrow(/not submitted/);
});
it("schedules escaped plain text only at a future time in the selected mailbox's local zone", async () => {
  vi.mocked(scheduleEmail).mockResolvedValue({
    id: "queued",
    sendAt: new Date(),
  } as Awaited<ReturnType<typeof scheduleEmail>>);
  const params = {
    emailAccountId: "{mailboxId}",
    title: "{title}",
    text: "{text}",
    recipient: "recipient@example.org",
    localTime: "2098-01-09T12:30",
    timezone: "{timezone}",
    requestId: "{requestId}",
  };
  await run("mail.schedule", params);
  expect(scheduleEmail).toHaveBeenCalledWith(
    event.mailboxId,
    expect.objectContaining({
      sendAt: "2098-01-09T04:30:00.000Z",
      email: {
        to: "recipient@example.org",
        subject: event.title,
        messageHtml: "Hello &lt;name&gt;<br>Second",
      },
    }),
  );
  await expect(
    run("mail.schedule", { ...params, localTime: "2001-01-01T00:00" }),
  ).rejects.toThrow(/future/);
  expect(scheduleEmail).toHaveBeenCalledTimes(1);
});
it("resolves the thread through the current mailbox and enforces its owner for invitation responses", async () => {
  await run("mail.updateThread", { ...mail, operation: "markUnread" });
  expect(provider.markReadThread).toHaveBeenCalledWith("thread", false);
  await run("mail.respondToInvitation", { ...mail, response: "tentative" });
  expect(respondToCalendarInvitation).toHaveBeenCalledWith(
    expect.objectContaining({
      emailAccountId: event.mailboxId,
      emailProvider: provider,
      messageId: event.messageId,
      response: "tentative",
    }),
  );
  vi.mocked(ruleMailbox).mockRejectedValueOnce(new Error("Mailbox not owned"));
  await expect(
    run("mail.respondToInvitation", { ...mail, response: "accepted" }),
  ).rejects.toThrow(/not owned/);
  expect(respondToCalendarInvitation).toHaveBeenCalledTimes(1);
});
it("reuses the same merge services and never merges contacts implicitly", async () => {
  await run("contacts.combine", { contactKeys: ["one", "two"] });
  expect(combineDirectoryContacts).toHaveBeenCalledWith(user, ["one", "two"]);
  await run("messages.combine", {
    chatIds: ["{chatId}", "other"],
    combineContacts: false,
  });
  expect(combineConversations).toHaveBeenCalledWith(user, {
    chatIds: ["my-chat", "other"],
    combineContacts: false,
  });
  expect(combineDirectoryContacts).toHaveBeenCalledTimes(1);
});
