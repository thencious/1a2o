import { beforeEach, describe, it, expect, vi } from "vitest";
import { createMockEmailProvider } from "@/utils/__mocks__/email-provider";
import { createTestLogger } from "@/__tests__/helpers";
import { createEmailProvider } from "@/utils/email/provider";
import { deliverWebhook } from "@/utils/outbound-webhook/call-webhook";
import { callMcpTool } from "@/utils/mcp/call-tool";
import { labelMessageAndSync } from "@/utils/label.server";
import { executeAction } from "./execute";
import { mailRuleDispatcher, runMailRuleAction } from "./mail-dispatch";
import { encodeWorkspaceAction } from "./mail-action";
import type { RuleAction, Domain } from "./workspace";
import { appendWorkspaceItem } from "@/utils/todo/storage";

const db = vi.hoisted(() => ({
  groups: vi.fn(),
  emailAccount: { findFirst: vi.fn() },
  rule: { findMany: vi.fn() },
  threadTracker: { updateMany: vi.fn(), upsert: vi.fn() },
  messagingChannel: { findFirst: vi.fn() },
  mcpConnection: { findFirst: vi.fn() },
  executedRule: { create: vi.fn(), update: vi.fn() },
  executedAction: { update: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/env", () => ({
  env: {
    NEXT_PUBLIC_BRAND_NAME: "1a2o",
    NEXT_PUBLIC_EMAIL_SEND_ENABLED: true,
    NEXT_PUBLIC_DELETE_EMAIL_ACTION_ENABLED: true,
  },
}));
vi.mock("@/utils/prisma", () => ({ default: db }));
vi.mock("@/utils/label.server", () => ({ labelMessageAndSync: vi.fn() }));
vi.mock("@/utils/ai/action-attachments", () => ({
  resolveActionAttachments: vi.fn(async () => []),
}));
vi.mock("@/utils/ai/choose-rule/draft-management", () => ({
  handlePreviousDraftDeletion: vi.fn(async () => ({ shouldCreateDraft: true })),
  updateExecutedActionWithDraftId: vi.fn(),
}));
vi.mock("@/utils/email/provider", () => ({ createEmailProvider: vi.fn() }));
vi.mock("@/utils/outbound-webhook/call-webhook", () => ({
  deliverWebhook: vi.fn(),
}));
vi.mock("@/utils/mcp/call-tool", () => ({ callMcpTool: vi.fn() }));
vi.mock("@/utils/integration-action.server", () => ({
  isIntegrationActionEnabledForUserId: vi.fn(async () => true),
}));
vi.mock("@/utils/todo/storage", () => ({ appendWorkspaceItem: vi.fn() }));
vi.mock("./workspace-store", () => ({
  workspaceFile: (_user: string, name: string) =>
    `../../.context/rule-exclusive-${process.pid}-${name}`,
  labelRulesFor: db.groups,
  reserveRun: vi.fn(async () => true),
  finishRun: vi.fn(),
  hashId: (...keys: string[]) => keys.join("-"),
}));
const logger = createTestLogger();
const client = createMockEmailProvider();
const account = {
  id: "owned",
  email: "self@example.org",
  account: { provider: "microsoft" },
  userId: "owner",
};
const item = {
  id: "observation",
  itemId: "unrelated-source-id",
  title: "Upcoming visit",
  text: "Details",
  email: "visitor@example.org",
  mailboxId: "other",
};
function run(action: RuleAction, source: Domain = "messages") {
  return executeAction(
    "owner",
    { source, item, key: "r", name: "Test rule", action },
    logger,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createEmailProvider).mockResolvedValue(client);
  db.emailAccount.findFirst.mockResolvedValue(account);
  db.groups.mockResolvedValue([]);
  db.rule.findMany.mockResolvedValue([]);
  db.threadTracker.updateMany.mockResolvedValue({ count: 0 });
  db.executedRule.create.mockImplementation(async ({ data }) => ({
    ...data,
    actionItems: [{ id: "action", ...data.actionItems.create }],
  }));
  db.mcpConnection.findFirst.mockResolvedValue({ id: "connection" });
});
describe("mail as a destination", () => {
  it.each([
    ["mail.archive", "archiveThread", ["thread1", account.email]],
    ["mail.star", "starMessage", ["msg1"]],
    ["mail.move", "moveThreadToFolder", ["thread1", account.email, "folder"]],
    ["mail.spam", "markSpam", ["thread1"]],
    ["mail.read", "markRead", ["thread1"]],
    ["mail.delete", "trashThread", ["thread1", account.email, "automation"]],
  ] as const)("routes %s through the existing mailbox engine", async (kind, operation, args) => {
    const result = await run({
      kind,
      target: account.id,
      messageId: "msg1",
      folder: "folder",
      approved: true,
    });
    expect(result.status).toBe("done");
    expect(db.emailAccount.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "owned", userId: "owner" } }),
    );
    expect(client.getMessage).toHaveBeenCalledWith("msg1");
    expect(client[operation]).toHaveBeenCalledWith(...args);
    expect(db.executedRule.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          messageId: "msg1",
          threadId: "thread1",
          emailAccountId: account.id,
        }),
      }),
    );
  });
  it("uses the selected mail directly if the trigger is Mail", async () => {
    await executeAction(
      "owner",
      {
        source: "mail",
        name: "Test",
        key: "test",
        action: { kind: "mail.star" },
        item: { ...item, mailboxId: "owned", itemId: "msg1" },
      },
      logger,
    );
    expect(client.starMessage).toHaveBeenCalledWith("msg1");
  });
  it("creates an unsent mail draft in the triggering account and still needs a destination from other tabs", async () => {
    const action = {
      kind: "mail.draft" as const,
      recipient: "person@example.org",
      title: "{title}",
      text: "{text}",
    };
    const result = await run(action, "mail");
    expect(result.status).toBe("done");
    expect(db.emailAccount.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "owner", id: item.mailboxId },
      }),
    );
    expect(client.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({ subject: item.title, to: action.recipient }),
    );
    await expect(run(action, "notes")).rejects.toThrow(
      "Choose a sending account",
    );
    expect(client.createDraft).toHaveBeenCalledTimes(1);
    await run({ ...action, target: account.id }, "mail");
    expect(db.emailAccount.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { userId: "owner", id: account.id } }),
    );
  });
  it("checks a notification channel against the triggering mailbox and email", async () => {
    db.messagingChannel.findFirst.mockResolvedValueOnce(null);
    const action = {
      kind: "mail.chatNotify" as const,
      channel: "other-channel",
      approved: true,
    };
    const event = { ...item, itemId: "msg1", mailboxId: account.id };
    await expect(
      executeAction(
        "owner",
        { source: "mail", item: event, key: "r", name: "Notify", action },
        logger,
      ),
    ).rejects.toThrow("connected notification");
    expect(client.getMessage).toHaveBeenCalledWith("msg1");
    expect(db.messagingChannel.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          emailAccountId: account.id,
          id: action.channel,
        }),
      }),
    );
    expect(db.executedRule.create).not.toHaveBeenCalled();
    await expect(run(action, "notes")).rejects.toThrow("Choose a mailbox");
  });
  it("will not fall back to a different email or mailbox", async () => {
    await expect(
      run({ kind: "mail.read", target: account.id }),
    ).rejects.toThrow("Choose the email");
    db.emailAccount.findFirst.mockResolvedValueOnce(null);
    await expect(
      run({ kind: "mail.read", target: "someone-else", messageId: "msg1" }),
    ).rejects.toThrow("connected mailbox");
    expect(createEmailProvider).not.toHaveBeenCalled();
    await expect(
      run({ kind: "mail.read", target: account.id, messageId: "missing" }),
    ).rejects.toThrow("unavailable");
    expect(client.markRead).not.toHaveBeenCalled();
  });
  it.each([
    "mail",
    "all",
  ] as const)("uses the selected message and expanded text for an approved reply from %s", async (source) => {
    const action: RuleAction = {
      kind: "mail.reply",
      text: "Confirmed {text}",
      ...(source === "all" && { target: "owned", messageId: "msg1" }),
    };
    const send = () =>
      executeAction(
        "owner",
        {
          manual: true,
          selectedItem: true,
          source,
          name: "Reply to highlight",
          key: "reply",
          item: {
            ...item,
            mailboxId: "owned",
            itemId: source === "mail" ? "msg1" : "unrelated",
            text: "Friday",
          },
          action,
        },
        logger,
      );
    await expect(send()).rejects.toThrow("Confirm");
    expect(client.replyToEmail).not.toHaveBeenCalled();
    action.approved = true;
    await send();
    expect(client.getMessage).toHaveBeenCalledExactlyOnceWith("msg1");
    expect(client.replyToEmail).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "msg1", threadId: "thread1" }),
      "Confirmed Friday",
      expect.any(Object),
    );
    expect(client.sendEmail).not.toHaveBeenCalled();
  });
  it("honors approval and resolves fields before emailing from an event", async () => {
    const action = {
      kind: "mail.send" as const,
      recipient: "{email}",
      title: "Re: {title}",
      text: "Here are {text}",
      cc: "copy@example.org",
      target: "owned",
    };
    await expect(run(action, "calendars")).rejects.toThrow("Confirm");
    await run({ ...action, approved: true }, "calendars");
    expect(client.getMessage).not.toHaveBeenCalled();
    expect(client.sendEmail).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        to: item.email,
        cc: action.cc,
        subject: "Re: Upcoming visit",
        messageText: "Here are Details",
      }),
    );
  });
  it("rejects an untrusted title or text as an email destination", async () => {
    await expect(
      run({
        kind: "mail.send",
        approved: true,
        target: "owned",
        recipient: "alerts@example.org",
        cc: "{text}",
        title: "Follow-up",
        text: "{text}",
      }),
    ).rejects.toThrow("email addresses");
    expect(client.sendEmail).not.toHaveBeenCalled();
  });
  it("does not report successful delivery when a forward is skipped", async () => {
    const message = await client.getMessage("msg1");
    const result = await run(
      {
        kind: "mail.forward",
        target: "owned",
        messageId: "msg1",
        recipient: message.headers.from,
        approved: true,
      },
      "notes",
    );
    expect(result.status).toBe("skipped");
    expect(client.forwardEmail).not.toHaveBeenCalled();
  });
  it("uses mailbox labels and syncs local mail metadata", async () => {
    vi.mocked(client.getLabelByName).mockResolvedValueOnce({
      id: "label-id",
      name: "Travel",
      type: "user",
    });
    await run(
      {
        kind: "mail.label",
        target: account.id,
        messageId: "msg1",
        label: "Travel",
      },
      "tasks",
    );
    expect(labelMessageAndSync).toHaveBeenCalledWith(
      expect.objectContaining({
        labelId: "label-id",
        emailAccountId: account.id,
        messageId: "msg1",
      }),
    );
  });
  it("replaces custom labels using the receiving mailbox and group, including cross-tab writes", async () => {
    const member = (
      label: string,
      exclusiveGroup?: string,
      mailboxId = account.id,
    ) => ({
      exclusiveGroup,
      mailboxId,
      actions: [{ kind: "mail.label", label }],
    });
    db.groups.mockResolvedValueOnce([
      member("High", "Impact"),
      member("Low", "Impact"),
      member("Personal", "Topic"),
      member("Urgent", "Impact", "different"),
      member("Bookkeeping"),
      member("INBOX", "Impact"),
    ]);
    const labels = [
      "High",
      "Low",
      "Personal",
      "Urgent",
      "Bookkeeping",
      "INBOX",
    ].map((name) => ({
      id: `id-${name}`,
      name,
      type: name === "INBOX" ? "system" : "user",
    }));
    vi.mocked(client.getLabelByName).mockResolvedValueOnce(labels[0]);
    vi.mocked(client.getLabels).mockResolvedValue(labels);
    await run(
      {
        kind: "mail.label",
        target: account.id,
        messageId: "msg1",
        label: "High",
      },
      "tasks",
    );
    expect(client.removeThreadLabels).toHaveBeenCalledExactlyOnceWith(
      "thread1",
      ["id-Low"],
    );
    expect(
      vi.mocked(labelMessageAndSync).mock.invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(client.removeThreadLabels).mock.invocationCallOrder[0],
    );
    expect(db.threadTracker.upsert).not.toHaveBeenCalled();
  });
  it("removes only other user labels on the selected thread for exclusive All, including ones without a rule", async () => {
    db.groups.mockResolvedValueOnce([
      {
        mailboxId: account.id,
        actions: [{ kind: "mail.label", label: "Solo", exclusiveGroup: "All" }],
      },
    ]);
    const labels = [
      { id: "chosen", name: "Solo", type: "user" },
      { id: "custom", name: "Manually added", type: "user" },
      { id: "hidden", name: "Hidden", type: "user" },
      { id: "INBOX", name: "Inbox", type: "system" },
      { id: "UNREAD", name: "Unread", type: "system" },
    ];
    vi.mocked(client.getLabelByName).mockResolvedValueOnce(labels[0]);
    vi.mocked(client.getLabels).mockResolvedValue(labels);
    await run(
      {
        kind: "mail.label",
        target: account.id,
        messageId: "msg1",
        label: "Solo",
        exclusiveGroup: "All",
      },
      "tasks",
    );
    expect(client.removeThreadLabels).toHaveBeenCalledExactlyOnceWith(
      "thread1",
      ["custom", "hidden"],
    );
  });
  it("tracks a configured reply without deleting anything once the group is removed", async () => {
    const label = "Waiting on me";
    db.rule.findMany.mockResolvedValueOnce([
      {
        systemType: "TO_REPLY",
        actions: [{ type: "LABEL", labelId: "a", label }],
      },
      {
        systemType: "ACTIONED",
        actions: [{ type: "LABEL", labelId: "b", label: "Completed" }],
      },
    ]);
    const labels = [
      { id: "a", name: label, type: "user" },
      { id: "b", name: "Completed", type: "user" },
    ];
    vi.mocked(client.getLabelByName).mockResolvedValueOnce(labels[0]);
    vi.mocked(client.getLabels).mockResolvedValue(labels);
    await run(
      { kind: "mail.label", target: account.id, messageId: "msg1", label },
      "notes",
    );
    expect(client.removeThreadLabels).not.toHaveBeenCalled();
    expect(db.threadTracker.upsert).toHaveBeenCalledTimes(1);
  });
  it("tracks a mailbox's configured reply label when applied by a rule in another tab", async () => {
    const label = "Follow up";
    db.groups.mockResolvedValueOnce(
      [label, "Read later"].map((name) => ({
        exclusiveGroup: "Follow-ups",
        mailboxId: account.id,
        actions: [{ kind: "mail.label", label: name }],
      })),
    );
    db.rule.findMany.mockResolvedValueOnce([
      {
        systemType: "TO_REPLY",
        actions: [{ type: "LABEL", labelId: "reply-id", label }],
      },
      {
        systemType: "FYI",
        actions: [{ type: "LABEL", labelId: "read-id", label: "Read later" }],
      },
    ]);
    const labels = [
      { id: "reply-id", name: label, type: "user" },
      { id: "read-id", name: "Read later", type: "user" },
    ];
    vi.mocked(client.getLabelByName)
      .mockResolvedValueOnce(labels[0])
      .mockResolvedValue(null);
    vi.mocked(client.getLabels).mockResolvedValue(labels);
    await run(
      { kind: "mail.label", target: account.id, messageId: "msg1", label },
      "tasks",
    );
    expect(db.rule.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ emailAccountId: account.id }),
      }),
    );
    expect(labelMessageAndSync).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ labelId: "reply-id" }),
    );
    expect(client.removeThreadLabels).toHaveBeenCalledExactlyOnceWith(
      "thread1",
      ["read-id"],
    );
    expect(db.threadTracker.upsert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        create: expect.objectContaining({
          type: "NEEDS_REPLY",
          emailAccountId: account.id,
          messageId: "msg1",
        }),
        update: expect.objectContaining({
          type: "NEEDS_REPLY",
          resolved: false,
        }),
      }),
    );
  });
  it("refuses inaccessible notification channels", async () => {
    db.messagingChannel.findFirst.mockResolvedValueOnce(null);
    await expect(
      run(
        {
          kind: "mail.chatNotify",
          messageId: "msg1",
          target: account.id,
          channel: "other",
          approved: true,
        },
        "agents",
      ),
    ).rejects.toThrow("connected notification");
    expect(db.executedRule.create).not.toHaveBeenCalled();
  });
  it("restricts integration writes to configured tools and forwards only the intended fields", async () => {
    const action = {
      kind: "mail.integration" as const,
      target: "owned",
      approved: true,
      integration: {
        name: "todoist",
        tool: "add-tasks",
        args: { content: "Discuss {title}", description: "{text}" },
      },
    };
    await expect(
      run({
        ...action,
        integration: { ...action.integration, tool: "unknown" },
      }),
    ).rejects.toThrow("Choose an integration");
    await run(action, "contacts");
    expect(callMcpTool).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        emailAccountId: "owned",
        toolName: "add-tasks",
        args: {
          tasks: [
            { content: "Discuss Upcoming visit", description: "Details" },
          ],
        },
      }),
    );
  });
  it("uses the safe webhook service with the actual trigger and records a rejected request", async () => {
    vi.mocked(deliverWebhook).mockResolvedValueOnce(false);
    await expect(
      run(
        {
          kind: "mail.webhook",
          url: "https://example.org/hooks",
          target: "owned",
          approved: true,
        },
        "notes",
      ),
    ).rejects.toThrow("did not confirm");
    expect(deliverWebhook).toHaveBeenCalledWith(
      "owner",
      "https://example.org/hooks",
      expect.objectContaining({
        item: expect.objectContaining({ source: "notes", title: item.title }),
      }),
    );
  });
  it("supports actions going out of native mail rules without invoking another mailbox rule", async () => {
    const email = await client.getMessage("msg1");
    const row = {
      id: "action",
      type: "INTEGRATION" as const,
      ...encodeWorkspaceAction({
        kind: "notes.create",
        title: "Email · {title}",
        text: "{sender}",
      }),
    };
    await runMailRuleAction({
      client,
      action: row,
      emailAccount: account,
      logger,
      email,
      executedRule: {
        id: "rule",
        messageId: email.id,
        threadId: email.threadId,
        emailAccountId: account.id,
        automated: true,
        ruleId: null,
        matchMetadata: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        status: "APPLYING",
        reason: null,
      },
    });
    expect(appendWorkspaceItem).toHaveBeenCalledWith(
      account.userId,
      expect.objectContaining({ title: `Email · ${email.headers.subject}` }),
      "notes",
    );
    expect(db.executedRule.create).not.toHaveBeenCalled();
  });
  it("passes the result from a native Mail action to its next workspace action", async () => {
    const email = await client.getMessage("msg1");
    const dispatch = mailRuleDispatcher(2);
    const run = (row: Parameters<typeof runMailRuleAction>[0]["action"]) =>
      dispatch({
        client,
        action: row,
        emailAccount: account,
        logger,
        email,
        executedRule: {
          id: "rule",
          messageId: email.id,
          threadId: email.threadId,
          emailAccountId: account.id,
          automated: true,
          ruleId: null,
          matchMetadata: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          status: "APPLYING",
          reason: null,
        },
      });
    await run({
      id: "one",
      type: "INTEGRATION",
      ...encodeWorkspaceAction({
        kind: "notes.create",
        title: "A receipt",
        text: "{text}",
      }),
    });
    await run({
      id: "two",
      type: "INTEGRATION",
      ...encodeWorkspaceAction({
        kind: "tasks.create",
        title: "Review {result.title}",
        text: "{result.id}",
      }),
    });
    expect(appendWorkspaceItem).toHaveBeenLastCalledWith(
      account.userId,
      expect.objectContaining({
        title: "Review A receipt",
        notes: expect.stringMatching(/^rule-/),
      }),
      "tasks",
    );
  });
});
