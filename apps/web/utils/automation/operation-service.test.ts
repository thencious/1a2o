import { expect, it, vi } from "vitest";
import { zenroRegistry } from "@/utils/ai/assistant/zenro-registry";
import { createScopedLogger } from "@/utils/logger";
import {
  sendMessage,
  reactToMessage,
  getConversationMessage,
  messageAsset,
} from "@/utils/beeper/service";
import { ruleFunctionAllowed, defaultInputs } from "./operation-fields";
import { functionCatalog, runAppFunction } from "./operation-service";
import type { RuleAction } from "./workspace";

vi.mock("server-only", () => ({}));
vi.mock("@/utils/beeper/service", () => ({
  sendMessage: vi.fn(),
  getConversationMessage: vi.fn(),
  messageAsset: vi.fn(),
  reactToMessage: vi.fn(),
}));

const logger = createScopedLogger("operation-test");
const owner = "test-owner";
const event = {
  id: "event",
  title: "Contact",
  text: "Text containing {requestId}",
  chatId: "chat",
  messageId: "message",
  requestId: crypto.randomUUID(),
};

function operation(name: string, values: unknown, approved = true): RuleAction {
  return {
    kind: "general.operation",
    approved,
    operation: { name, input: JSON.stringify(values) },
  };
}
it("derives the rule editor from the actual app functions and omits secrets and interactive tickets", () => {
  const catalog = functionCatalog(owner, logger);
  expect(catalog.map((f) => f.name)).toEqual(
    expect.arrayContaining(
      Object.keys(zenroRegistry(owner, logger)).filter(ruleFunctionAllowed),
    ),
  );
  expect(catalog.map((f) => f.name)).toEqual(
    expect.arrayContaining([
      "messages.send",
      "messages.react",
      "messages.schedule",
      "messages.scheduled",
      "messages.updateScheduled",
      "messages.sendScheduledNow",
      "messages.cancelScheduled",
      "messages.combine",
      "contacts.combine",
      "mail.respondToInvitation",
      "mail.schedule",
      "mail.updateThread",
      "calendars.saveEvent",
      "workspace.mutate",
      "contacts.search",
      "usage.read",
      "mail.read",
      "agents.command",
    ]),
  );
  expect(
    catalog
      .find((f) => f.name === "agents.command")
      ?.fields.find((f) => f.key === "op")?.options,
  ).not.toContain("connect");
  expect(JSON.stringify(catalog)).not.toMatch(/ntfyToken|ntfyTopic/);
  expect(
    catalog
      .find((f) => f.name === "messages.schedule")
      ?.fields.filter((f) => f.required)
      .map((f) => f.key),
  ).toEqual(
    expect.arrayContaining([
      "chatId",
      "text",
      "timezone",
      "localTime",
      "requestId",
    ]),
  );
});
it("executes a configured function on the source message without expanding references from its content", async () => {
  const catalog = functionCatalog(owner, logger);
  const send = defaultInputs(
    catalog.find((f) => f.name === "messages.send")!,
    "messages",
  );
  await runAppFunction(owner, operation("messages.send", send), event, logger);
  expect(sendMessage).toHaveBeenCalledWith(owner, {
    chatId: "chat",
    text: event.text,
    requestId: event.requestId,
  });
  const reaction = defaultInputs(
    catalog.find((f) => f.name === "messages.react")!,
    "messages",
  );
  await runAppFunction(
    owner,
    operation("messages.react", { ...reaction, reactionKey: "👍" }),
    event,
    logger,
  );
  expect(reactToMessage).toHaveBeenCalledWith(owner, {
    chatId: "chat",
    messageId: "message",
    reactionKey: "👍",
    remove: false,
    requestId: event.requestId,
  });
});
it("forwards a changing number of attachments without asking for internal IDs and reports partial delivery", async () => {
  vi.clearAllMocks();
  const values = defaultInputs(
    functionCatalog(owner, logger).find((f) => f.name === "messages.forward")!,
    "messages",
  );
  const forward = operation("messages.forward", {
    ...values,
    targetChatId: "colleague",
  });
  const source = {
    id: "message",
    chatId: "chat",
    text: "See attachments",
    deleted: false,
    attachments: [0, 1, 2].map((index) => ({
      index,
      name: `attachment-${index}.txt`,
      mime: "text/plain",
    })),
  };
  vi.mocked(getConversationMessage).mockResolvedValue(
    source as Awaited<ReturnType<typeof getConversationMessage>>,
  );
  vi.mocked(messageAsset).mockImplementation(
    async () => new Response("Sample"),
  );
  const send = vi.mocked(sendMessage);
  await runAppFunction(owner, forward, event, logger);
  const ids = send.mock.calls.map(([, msg]) => msg.requestId);
  expect(new Set(ids).size).toBe(3);
  expect(ids[0]).toBe(event.requestId);
  expect(send.mock.calls.map(([, msg]) => [msg.chatId, msg.text])).toEqual([
    ["colleague", "See attachments"],
    ["colleague", ""],
    ["colleague", ""],
  ]);
  send.mockClear();
  await runAppFunction(owner, forward, event, logger);
  expect(send.mock.calls.map(([, msg]) => msg.requestId)).toEqual(ids);
  send.mockClear();
  send
    .mockResolvedValueOnce({
      pendingMessageID: "pending",
      chatID: "colleague",
    } as Awaited<ReturnType<typeof sendMessage>>)
    .mockRejectedValueOnce(new Error("delivery uncertain"));
  await expect(runAppFunction(owner, forward, event, logger)).rejects.toThrow(
    /confirm|destination/i,
  );
  expect(send).toHaveBeenCalledTimes(2);
});
it("fails closed for missing or invalid fields and actions outside the selected capabilities", async () => {
  vi.clearAllMocks();
  for (const action of [
    operation("messages.send", {}, false),
    operation("messages.send", {
      text: "Hi",
      chatId: "{chatId}",
      requestId: "not a uuid",
    }),
    operation("messages.send", {
      chatId: "{result.missing}",
      text: "Hi",
      requestId: "{requestId}",
    }),
    operation("messages.send", {
      chatId: "{chatId}",
      text: "Hi",
      requestId: "{requestId}",
      unexpected: "value",
    }),
    operation("agents.command", { op: "connect" }),
    operation("tasks.saveSettings", { ntfyToken: "token" }),
    operation("workspace.save", {}),
    operation("workspace.mutate", {
      operation: "create",
      id: "existing",
      workspace: "notes",
      title: "Wrong",
    }),
    operation("workspace.mutate", {
      operation: "{text}",
      id: "existing",
      workspace: "notes",
    }),
    operation("workspace.mutate", { operation: "delete", workspace: "notes" }),
    operation("constructor", {}),
  ])
    await expect(
      runAppFunction(owner, action, event, logger),
    ).rejects.toThrow();
  expect(sendMessage).not.toHaveBeenCalled();
});
