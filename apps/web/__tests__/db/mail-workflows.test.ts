import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { NextRequest } from "next/server";
import { POST as poll } from "@/app/api/cron/local-ai/route";
import { processHistoryItem } from "@/utils/webhook/process-history-item";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import prisma from "@/utils/prisma";
import { createTestLogger, getMockMessage } from "@/__tests__/helpers";
import { createMockEmailProvider } from "@/utils/__mocks__/email-provider";
import { runRules } from "@/utils/ai/choose-rule/run-rules";
import { getEmailAccountForRuleExecution } from "@/utils/user/get";
import {
  discoverMailboxRules,
  saveWorkflowConfig,
  readRuns,
} from "@/utils/automation/workspace-store";
import { saveWorkflows, type Workflow } from "@/utils/automation/workspace";
import { changeMailboxSetting } from "@/utils/automation/mail-settings";
import { mailObservations, sentMailSince } from "@/utils/automation/mail-event";
import { processObserved } from "@/utils/automation/observe";
import { handleOutboundReply } from "@/utils/reply-tracker/outbound";
import { tagBackfillBatch } from "@/utils/ai/choose-rule/batch-tagging";
import { SystemType } from "@/generated/prisma/enums";
import type { RuleWithActions } from "@/utils/types";

const app = vi.hoisted(() => ({
  root: "",
  openProvider: vi.fn(),
  classify: vi.fn(),
  labels: vi.fn(),
  track: vi.fn(),
  draft: vi.fn(),
  cold: vi.fn(),
  bulk: vi.fn(),
  addNote: vi.fn(),
}));
vi.mock("@/utils/email/provider", () => ({
  createEmailProvider: app.openProvider,
}));
vi.mock("@/utils/internal-api", () => ({
  isValidInternalApiKey: (headers: Headers) =>
    headers.get("x-api-key") === "test",
}));
vi.mock("@/utils/middleware", async () => {
  const { createWithErrorTestMiddleware } = await vi.importActual<
    typeof import("@/__tests__/helpers")
  >("@/__tests__/helpers");
  return createWithErrorTestMiddleware();
});
vi.mock("@/utils/otp-push", () => ({ sendOtpPushNotification: vi.fn() }));
vi.mock("@/utils/follow-up/labels", () => ({ clearFollowUpLabel: vi.fn() }));
vi.mock("@/utils/local-workspace", () => ({
  localWorkspaceRoot: () => app.root,
}));
vi.mock("@/utils/ai-routing/dispatch", () => ({
  actionCompletion: app.classify,
}));
vi.mock("@/utils/llms", () => ({ createGenerateObject: () => app.bulk }));
vi.mock("@/utils/llms/model", () => ({ getModel: () => ({ model: {} }) }));
vi.mock("@/utils/label.server", () => ({ labelMessageAndSync: app.labels }));
vi.mock("@/utils/rule/pattern-preference", () => ({
  senderLearningEnabled: async () => false,
}));
vi.mock("@/utils/cold-email/is-cold-email", () => ({ isColdEmail: app.cold }));
vi.mock("@/utils/ai/action-attachments", () => ({
  resolveActionAttachments: async () => [],
}));
vi.mock("@/utils/ai/choose-rule/draft-management", () => ({
  handlePreviousDraftDeletion: async () => ({ shouldCreateDraft: true }),
  updateExecutedActionWithDraftId: vi.fn(),
}));
vi.mock("@/utils/reply-tracker/generate-draft", () => ({
  fetchMessagesAndGenerateDraftWithConfidenceThreshold: app.draft,
}));
vi.mock("@/utils/reply-tracker/handle-conversation-status", () => ({
  updateThreadTrackers: app.track,
}));
vi.mock("@/utils/redis/outbound-thread-status", () => ({
  acquireOutboundThreadStatusLock: async () => "token",
  clearOutboundThreadStatusLock: async () => true,
  markOutboundThreadStatusProcessed: async () => true,
}));
vi.mock("@/utils/todo/storage", () => ({ appendWorkspaceItem: app.addNote }));

const logger = createTestLogger();
const types = [
  SystemType.NOTIFICATION,
  SystemType.RECEIPT,
  SystemType.TO_REPLY,
  SystemType.AWAITING_REPLY,
  SystemType.FYI,
  SystemType.ACTIONED,
  SystemType.COLD_EMAIL,
];
const email = "mail-migration@example.org";
const accountFor = async (emailAccountId: string) =>
  (await getEmailAccountForRuleExecution({ emailAccountId }))!;
const messageFor = (id: string, outgoing = false) => ({
  ...getMockMessage({
    id,
    threadId: `thread-${id}`,
    from: outgoing ? email : "sender@example.org",
    to: outgoing ? "sender@example.org" : email,
  }),
  internalDate: String(Date.now()),
});

describe.skipIf(!process.env.RUN_DB_TESTS)(
  "workspace mailbox integration",
  { timeout: 30_000 },
  () => {
    let emailAccount: Awaited<ReturnType<typeof accountFor>>;
    let rules: RuleWithActions[];
    let provider: ReturnType<typeof createMockEmailProvider>;
    let userId: string;
    let calls: {
      rules: { id: string; condition: string }[];
      items: { id: string; direction: string; text: string }[];
    }[];
    const save = async (edit: (r: Workflow[]) => Workflow[]) => {
      const book = await discoverMailboxRules(userId);
      return saveWorkflowConfig(
        userId,
        saveWorkflows.parse({
          ...book,
          domain: "mail",
          rules: edit(book.rules),
        }),
      );
    };
    const run = (id: string, isTest = false, skipDraftReplies = false) =>
      runRules({
        emailAccount,
        message: messageFor(id),
        rules,
        provider,
        modelType: "economy",
        logger,
        isTest,
        skipDraftReplies,
      });
    beforeEach(async () => {
      vi.clearAllMocks();
      app.root = await mkdtemp(join(tmpdir(), "1a2o-mail-rules-"));
      await prisma.user.deleteMany({ where: { email } });
      const user = await prisma.user.create({ data: { email } });
      userId = user.id;
      vi.stubEnv("LOCAL_BEEPER_OWNER_ID", userId);
      const a = await prisma.account.create({
        data: {
          userId,
          type: "oauth",
          provider: "google",
          providerAccountId: email,
        },
      });
      const m = await prisma.emailAccount.create({
        data: { email, userId, accountId: a.id },
      });
      emailAccount = await accountFor(m.id);
      for (const type of types) {
        const rule = await prisma.rule.create({
          data: {
            emailAccountId: m.id,
            systemType: type,
            name: type,
            instructions: `Apply ${type}`,
            runOnThreads: true,
            enabled: true,
            automate: true,
            actions: {
              create: {
                type: "LABEL",
                label: type,
                labelId: `existing-${type}`,
              },
            },
          },
        });
        if (type === "TO_REPLY")
          await prisma.action.create({
            data: {
              ruleId: rule.id,
              emailAccountId: m.id,
              type: "DRAFT_EMAIL",
            },
          });
      }
      rules = await prisma.rule.findMany({
        where: { emailAccountId: m.id },
        include: { actions: true },
      });
      provider = createMockEmailProvider();
      vi.mocked(provider.getLabels).mockResolvedValue(
        types.map((name) => ({ id: `existing-${name}`, name, type: "user" })),
      );
      vi.mocked(provider.draftEmail).mockResolvedValue({ draftId: "draft" });
      app.draft.mockResolvedValue({
        draft: "A thoughtful response",
        confidence: 1,
      });
      app.cold.mockResolvedValue({
        isColdEmail: false,
        reason: "hasPreviousEmail",
      });
      calls = [];
      app.classify.mockImplementation(async (_id, _url, options) => {
        const data = JSON.parse(JSON.parse(options.body).messages[1].content);
        calls.push(data);
        const results = [
          {
            id: "0",
            ruleIds: data.rules.map((r: { id: string }) => r.id).reverse(),
          },
        ];
        return Response.json({
          choices: [{ message: { content: JSON.stringify({ results }) } }],
        });
      });
    });
    afterEach(async () => {
      vi.unstubAllEnvs();
      await prisma.user.deleteMany({ where: { email } });
      if (app.root) await rm(app.root, { recursive: true, force: true });
    });
    test("concurrent deliveries share a single decision, status and draft, with linked history", async () => {
      const [first] = await Promise.all([run("same"), run("same")]);
      expect(first.map((r) => r.rule?.name)).toEqual([
        "RECEIPT",
        "NOTIFICATION",
        "TO_REPLY",
      ]);
      expect(calls).toHaveLength(1);
      expect(calls[0].rules).toHaveLength(6);
      expect(
        app.labels.mock.calls.map(([request]) => request.labelName),
      ).toEqual(["RECEIPT", "NOTIFICATION", "TO_REPLY"]);
      expect(app.track).toHaveBeenCalledTimes(1);
      expect(provider.removeThreadLabels).toHaveBeenCalledExactlyOnceWith(
        "thread-same",
        expect.arrayContaining([
          "existing-AWAITING_REPLY",
          "existing-FYI",
          "existing-ACTIONED",
        ]),
      );
      expect(
        vi.mocked(provider.removeThreadLabels).mock.calls[0][1],
      ).toHaveLength(3);
      expect(app.draft).toHaveBeenCalledTimes(1);
      expect(provider.draftEmail).toHaveBeenCalledTimes(1);
      expect(provider.sendEmail).not.toHaveBeenCalled();
      const applied = await prisma.executedRule.findMany({
        where: { emailAccountId: emailAccount.id, status: "APPLIED" },
        include: { actionItems: true },
      });
      expect(applied).toHaveLength(4);
      expect(
        applied.every((row) => rules.some((r) => r.id === row.ruleId)),
      ).toBe(true);
      expect(
        (await readRuns(userId)).filter((row) => row.status === "done"),
      ).toHaveLength(4);
    });
    test("retries a failed label on redelivery and never repeats a confirmed write", async () => {
      app.labels.mockRejectedValueOnce(new Error("Label service unavailable"));
      await expect(run("retry-label")).rejects.toThrow();
      const first = await prisma.executedRule.findFirstOrThrow({
        where: { emailAccountId: emailAccount.id, messageId: "retry-label" },
        include: { actionItems: true },
      });
      expect(first.status).toBe("ERROR");
      expect(first.actionItems[0].executionStatus).toBe("FAILED");
      const replay = await run("retry-label");
      const restored = await prisma.executedRule.findUniqueOrThrow({
        where: { id: first.id },
        include: { actionItems: true },
      });
      expect(restored.status).toBe("APPLIED");
      expect(restored.actionItems).toMatchObject([
        { id: first.actionItems[0].id, executionStatus: "SUCCEEDED" },
      ]);
      expect(replay.find((r) => r.rule?.name === "RECEIPT")?.status).toBe(
        "APPLIED",
      );
      await run("retry-label");
      expect(app.labels.mock.calls.map(([r]) => r.labelName)).toEqual([
        "RECEIPT",
        "RECEIPT",
        "NOTIFICATION",
        "TO_REPLY",
      ]);
      expect(provider.draftEmail).toHaveBeenCalledTimes(1);
      expect(app.classify).toHaveBeenCalledTimes(1);
    });

    test("resumes draft generation after the label committed without replaying the label", async () => {
      app.draft.mockRejectedValueOnce(new Error("Model unavailable"));
      await expect(run("retry-draft")).rejects.toThrow();
      expect(provider.draftEmail).not.toHaveBeenCalled();
      const [again] = await Promise.all([
        run("retry-draft"),
        run("retry-draft"),
      ]);
      expect(app.draft).toHaveBeenCalledTimes(2);
      expect(app.labels).toHaveBeenCalledTimes(3);
      expect(provider.draftEmail).toHaveBeenCalledTimes(1);
      expect(provider.sendEmail).not.toHaveBeenCalled();
      const applied = await prisma.executedRule.findMany({
        where: {
          emailAccountId: emailAccount.id,
          messageId: "retry-draft",
          status: "APPLIED",
        },
        include: { actionItems: true },
      });
      expect(applied).toHaveLength(4);
      expect(
        applied
          .flatMap((r) => r.actionItems)
          .filter((a) => a.type === "DRAFT_EMAIL"),
      ).toMatchObject([{ executionStatus: "SUCCEEDED" }]);
      expect(
        again
          .find((r) => r.rule?.name === "TO_REPLY")
          ?.actionItems?.map((a) => a.type),
      ).toEqual(["LABEL", "DRAFT_EMAIL"]);
    });

    async function pollArrival(messageId: string) {
      app.openProvider.mockResolvedValue(provider);
      vi.mocked(provider.getMessage).mockResolvedValue(messageFor(messageId));
      const response = await poll(
        new NextRequest("http://localhost:3000/api/cron/local-ai", {
          method: "POST",
          headers: { "x-api-key": "test" },
          body: JSON.stringify({
            operation: "process",
            emailAccountId: emailAccount.id,
            messageId,
          }),
        }),
      );
      expect(response.status).toBe(200);
      return response.json();
    }
    async function redeliverWebhook(messageId: string) {
      await processHistoryItem(
        { messageId, message: messageFor(messageId) },
        {
          provider,
          emailAccount: {
            ...emailAccount,
            autoCategorizeSenders: false,
            filingEnabled: false,
            filingPrompt: null,
            filingConfirmationSendEmail: false,
          },
          hasAutomationRules: true,
          hasAiAccess: true,
          rules,
          logger,
        },
      );
    }

    test.each([
      "poller",
      "webhook",
    ])("%s resumes an unfinished draft even after the label is recorded", async (source) => {
      const id = `partial-${source}`;
      app.draft.mockRejectedValueOnce(new Error("Model not available"));
      await expect(run(id)).rejects.toThrow();
      expect(app.labels).toHaveBeenCalledTimes(3);
      expect(provider.draftEmail).not.toHaveBeenCalled();
      if (source === "poller")
        expect(await pollArrival(id)).toMatchObject({ processed: true });
      else await redeliverWebhook(id);
      expect(provider.draftEmail).toHaveBeenCalledTimes(1);
      expect(await pollArrival(id)).toMatchObject({
        processed: true,
        existing: true,
      });
      expect(app.draft).toHaveBeenCalledTimes(2);
      expect(app.labels).toHaveBeenCalledTimes(3);
      expect(app.classify).toHaveBeenCalledTimes(1);
      expect(app.cold).toHaveBeenCalledTimes(1);
      expect(provider.sendEmail).not.toHaveBeenCalled();
    });

    test("recovery respects later edits and does not substitute a different winning rule", async () => {
      app.draft.mockRejectedValueOnce(new Error("Model not available"));
      await expect(run("opt-out")).rejects.toThrow();
      await save((rows) =>
        rows.map((r) => (r.name === "TO_REPLY" ? { ...r, enabled: false } : r)),
      );
      await pollArrival("opt-out");
      expect(app.classify).toHaveBeenCalledTimes(1);
      expect(app.draft).toHaveBeenCalledTimes(1);
      expect(app.labels).toHaveBeenCalledTimes(3);
      expect(provider.draftEmail).not.toHaveBeenCalled();
      expect(await pollArrival("opt-out")).toMatchObject({
        processed: true,
        existing: true,
      });
    });

    test("retries group cleanup after a confirmed add without repeating the label, AI or draft", async () => {
      vi.mocked(provider.removeThreadLabels).mockRejectedValueOnce(
        new Error("Provider unavailable"),
      );
      await expect(run("cleanup")).rejects.toThrow();
      expect(app.labels).toHaveBeenCalledTimes(3);
      expect(app.track).not.toHaveBeenCalled();
      expect(provider.draftEmail).not.toHaveBeenCalled();
      await run("cleanup");
      expect(provider.removeThreadLabels).toHaveBeenCalledTimes(2);
      expect(app.labels).toHaveBeenCalledTimes(3);
      expect(app.track).toHaveBeenCalledTimes(1);
      expect(provider.draftEmail).toHaveBeenCalledTimes(1);
      expect(app.classify).toHaveBeenCalledTimes(1);
      expect(provider.sendEmail).not.toHaveBeenCalled();
    });

    test("runs one winner per editable group and independent labels on the same email", async () => {
      await save((rows) =>
        rows.map((r, i) =>
          i < 2
            ? { ...r, exclusiveGroup: "Priority" }
            : i === 4
              ? { ...r, exclusiveGroup: null }
              : r,
        ),
      );
      await run("groups");
      expect(app.labels.mock.calls.map(([args]) => args.labelName)).toEqual([
        "RECEIPT",
        "TO_REPLY",
        "FYI",
      ]);
      expect(provider.removeThreadLabels).toHaveBeenCalledTimes(2);
      expect(provider.removeThreadLabels).toHaveBeenNthCalledWith(
        1,
        "thread-groups",
        ["existing-NOTIFICATION"],
      );
      expect(provider.removeThreadLabels).toHaveBeenNthCalledWith(
        2,
        "thread-groups",
        expect.arrayContaining([
          "existing-AWAITING_REPLY",
          "existing-ACTIONED",
        ]),
      );
      expect(
        vi.mocked(provider.removeThreadLabels).mock.calls[1][1],
      ).toHaveLength(2);
      expect(provider.draftEmail).toHaveBeenCalledTimes(1);
      expect(app.classify).toHaveBeenCalledTimes(1);
    });
    test("retries a tracker after the provider acknowledged the label without labeling twice", async () => {
      app.track.mockRejectedValueOnce(new Error("Tracking offline"));
      await expect(run("tracker")).rejects.toThrow();
      expect(app.labels).toHaveBeenCalledTimes(3);
      expect(provider.draftEmail).not.toHaveBeenCalled();
      expect(await pollArrival("tracker")).toMatchObject({ processed: true });
      expect(app.track).toHaveBeenCalledTimes(2);
      expect(app.labels).toHaveBeenCalledTimes(3);
      expect(provider.draftEmail).toHaveBeenCalledTimes(1);
    });

    test("never acknowledges a missing label ID and recovers when the provider resolves it", async () => {
      const rule = rules.find((r) => r.systemType === "RECEIPT")!;
      rule.actions[0].labelId = null;
      vi.mocked(provider.createLabel).mockResolvedValueOnce({
        id: "",
        type: "user",
        name: "RECEIPT",
      });
      await expect(run("missing-label-id")).rejects.toThrow();
      expect(app.labels).not.toHaveBeenCalled();
      vi.mocked(provider.getLabelByName).mockResolvedValueOnce({
        id: "resolved-id",
        type: "user",
        name: "RECEIPT",
      });
      await run("missing-label-id");
      expect(app.labels.mock.calls.map(([r]) => r.labelId)).toEqual([
        "resolved-id",
        "existing-NOTIFICATION",
        "existing-TO_REPLY",
      ]);
      expect(provider.draftEmail).toHaveBeenCalledTimes(1);
    });

    test("an empty provider draft ID is unconfirmed and must not be retried", async () => {
      vi.mocked(provider.draftEmail).mockResolvedValueOnce({ draftId: "" });
      await expect(run("empty-draft-id")).rejects.toThrow();
      const replay = await run("empty-draft-id");
      expect(replay.find((r) => r.rule?.name === "TO_REPLY")?.status).toBe(
        "ERROR",
      );
      expect(provider.draftEmail).toHaveBeenCalledTimes(1);
    });

    test("keeps a failed draft's label checkpoint across the daily retry boundary", async () => {
      const start = Date.now();
      const clock = vi.spyOn(Date, "now").mockReturnValue(start);
      try {
        app.draft.mockRejectedValueOnce(new Error("Daily quota exhausted"));
        await expect(run("yesterday")).rejects.toThrow();
        const original = messageFor("yesterday");
        clock.mockReturnValue(start + 26 * 60 * 60 * 1000);
        await run("another-arrival");
        expect(provider.draftEmail).toHaveBeenCalledTimes(1);
        const recovered = await runRules({
          emailAccount,
          provider,
          message: original,
          rules,
          isTest: false,
          modelType: "economy",
          logger,
        });
        expect(
          recovered
            .find((r) => r.rule?.name === "TO_REPLY")
            ?.actionItems?.map((a) => a.type),
        ).toEqual(["LABEL", "DRAFT_EMAIL"]);
        expect(app.labels).toHaveBeenCalledTimes(6);
        expect(provider.draftEmail).toHaveBeenCalledTimes(2);
        expect(provider.sendEmail).not.toHaveBeenCalled();
      } finally {
        clock.mockRestore();
      }
    });

    test("does not report or repeat an unconfirmed draft write", async () => {
      vi.mocked(provider.draftEmail).mockRejectedValueOnce(
        new Error("Connection lost during save"),
      );
      await expect(run("uncertain-draft")).rejects.toThrow();
      const replay = await run("uncertain-draft");
      expect(provider.draftEmail).toHaveBeenCalledTimes(1);
      expect(app.labels).toHaveBeenCalledTimes(3);
      const result = replay.find((r) => r.rule?.name === "TO_REPLY");
      expect(result?.status).toBe("ERROR");
      expect(result?.actionItems?.map((a) => a.type)).toEqual(["LABEL"]);
      expect(
        (await readRuns(userId)).find((r) => r.action === "mail.draftReply")
          ?.status,
      ).toBe("failed");
    });

    test("a declined draft stays declined on later deliveries", async () => {
      app.draft.mockResolvedValueOnce({ draft: null });
      for (let attempt = 0; attempt < 2; attempt++) {
        const outcome = await run("no-confident-reply");
        expect(
          outcome
            .find((r) => r.rule?.name === "TO_REPLY")
            ?.actionItems?.map((a) => a.type),
        ).toEqual(["LABEL"]);
      }
      expect(app.draft).toHaveBeenCalledTimes(1);
      expect(provider.draftEmail).not.toHaveBeenCalled();
    });

    test.each([
      true,
      false,
    ])("one group across mailbox scopes has one actual winner, global first %s", async (globalFirst) => {
      const book = await save((rules) => {
        const local = rules[2];
        const shared: Workflow = {
          id: "shared",
          trigger: "mail.received",
          name: "Shared",
          enabled: true,
          prompt: "Match personal messages.",
          promptSteps: ["match"],
          matchPolicy: "all",
          filters: [],
          actions: [
            {
              kind: "mail.label",
              label: "Shared",
              exclusiveGroup: "Conversation status",
            },
          ],
        };
        return globalFirst ? [shared, local] : [local, shared];
      });
      const id = `mixed-scope-${globalFirst}`;
      const message = messageFor(id);
      const observed = mailObservations(
        message,
        emailAccount,
        "Incoming",
        Number(message.internalDate),
      );
      // Desktop polling and the provider delivery can arrive in either order.
      const pollMessage = () =>
        processObserved(
          userId,
          new Map([["mail", book]]),
          observed,
          logger,
          true,
        );
      if (globalFirst) await pollMessage();
      await run(id);
      await pollMessage();
      expect(calls).toHaveLength(1);
      expect(calls[0].rules).toHaveLength(2);
      expect(app.labels.mock.calls.map(([a]) => a.labelName)).toEqual([
        globalFirst ? "Shared" : "TO_REPLY",
      ]);
      expect(app.draft).toHaveBeenCalledTimes(globalFirst ? 0 : 1);
      expect(provider.sendEmail).not.toHaveBeenCalled();
    });
    test("saves edits, changes priority, pauses and deletes without reactivating retained records", async () => {
      const updated = await save((rules) => [
        {
          ...rules[4],
          prompt: "Only project updates",
          actions: [{ kind: "mail.label", label: "Updates" }],
        },
        { ...rules[0], enabled: false },
        rules[2],
      ]);
      expect((await discoverMailboxRules(userId)).rules).toEqual(updated.rules);
      await run("new");
      expect(calls[0].rules.map((r) => r.condition)).toEqual([
        "Only project updates",
        expect.stringContaining("TO_REPLY"),
      ]);
      expect(app.labels.mock.calls.map(([args]) => args.labelName)).toEqual([
        "Updates",
      ]);
      // Changing the target to an ordinary, unmapped label must not keep a hidden FYI action.
      expect(app.track).not.toHaveBeenCalled();
      // The editable group still applies even though the new label has no tracker.
      expect(provider.removeThreadLabels).toHaveBeenCalledExactlyOnceWith(
        "thread-new",
        ["existing-TO_REPLY"],
      );
      expect(app.draft).not.toHaveBeenCalled();
      await save(() => []);
      await run("after");
      expect(calls).toHaveLength(1);
      expect(app.labels).toHaveBeenCalledTimes(1);
      expect((await discoverMailboxRules(userId)).rules).toEqual([]);
    });
    test("dry-run cannot write, cold outreach preempts ordinary matches, and neither sends", async () => {
      await run("dry", true);
      expect(app.labels).not.toHaveBeenCalled();
      expect(app.draft).not.toHaveBeenCalled();
      expect(
        await prisma.executedRule.count({
          where: { emailAccountId: emailAccount.id },
        }),
      ).toBe(0);
      app.cold.mockResolvedValue({
        isColdEmail: true,
        reason: "ai",
        aiReason: "Outreach",
      });
      await run("cold");
      expect(calls).toHaveLength(1);
      expect(app.labels.mock.calls.map(([args]) => args.labelName)).toEqual([
        "COLD_EMAIL",
      ]);
      expect(provider.sendEmail).not.toHaveBeenCalled();
    });
    test("sent replies obey edited conditions, order and direction, with no self draft", async () => {
      await save((r) => [
        r[0],
        r[1],
        r[4],
        { ...r[3], prompt: "Promised to send samples" },
        r[2],
        r[5],
      ]);
      const message = messageFor("sent", true);
      vi.mocked(provider.getThreadMessages).mockResolvedValue([message]);
      vi.mocked(provider.isSentMessage).mockReturnValue(true);
      await handleOutboundReply({ emailAccount, logger, message, provider });
      expect(calls[0].items[0].direction).toBe("Outgoing");
      expect(calls[0].rules.map((r) => r.condition)).toEqual([
        "Promised to send samples",
        expect.stringContaining("TO_REPLY"),
        expect.stringContaining("ACTIONED"),
      ]);
      expect(app.labels.mock.calls.map(([args]) => args.labelName)).toEqual([
        "AWAITING_REPLY",
      ]);
      expect(app.draft).not.toHaveBeenCalled();
      const book = await discoverMailboxRules(userId);
      expect(sentMailSince(book, email, emailAccount.id)).toBeGreaterThan(0);
      expect(sentMailSince(book, email, "different")).toBeUndefined();
      await processObserved(
        userId,
        new Map([["mail", book]]),
        mailObservations(
          message,
          emailAccount,
          "Outgoing",
          Number(message.internalDate),
        ),
        logger,
        true,
      );
      expect(provider.getThreadMessages).toHaveBeenCalledTimes(1);
      expect(app.track).toHaveBeenCalledTimes(1);
      expect(app.classify).toHaveBeenCalledTimes(1);
    });
    test("existing settings change the shared action, preserve the label and respect pause", async () => {
      const row = rules.find((r) => r.systemType === "TO_REPLY")!;
      const off = await changeMailboxSetting(userId, emailAccount.id, {
        kind: "draft",
        id: row.id,
        enabled: false,
      });
      const updated = off?.rules.find((r) => r.id === row.id);
      expect(updated?.enabled).toBe(true);
      expect(updated?.actions).toEqual([
        { kind: "mail.label", label: "TO_REPLY" },
      ]);
      await run("no-draft");
      expect(app.track).toHaveBeenCalledTimes(1);
      expect(app.draft).not.toHaveBeenCalled();
      await changeMailboxSetting(userId, emailAccount.id, {
        kind: "draft",
        id: row.id,
        enabled: true,
      });
      await run("draft-again");
      expect(app.draft).toHaveBeenCalledTimes(1);
      await changeMailboxSetting(userId, emailAccount.id, {
        kind: "all",
        enabled: false,
      });
      await run("silent");
      expect(app.track).toHaveBeenCalledTimes(2);
      expect(app.classify).toHaveBeenCalledTimes(2);
      expect(
        (await discoverMailboxRules(userId)).rules.every((r) => !r.enabled),
      ).toBe(true);
    });
    test("a saved mailbox rule can do a cross-tab action with no legacy action running", async () => {
      await save((r) => [
        {
          ...r[0],
          actions: [{ kind: "notes.create", title: "{title}", text: "{text}" }],
        },
      ]);
      await run("cross-tab");
      expect(app.addNote).toHaveBeenCalledTimes(1);
      expect(app.labels).not.toHaveBeenCalled();
      expect(app.draft).not.toHaveBeenCalled();
      expect(await readRuns(userId)).toMatchObject([
        { action: "notes.create", status: "done" },
      ]);
    });
    test("backfill keeps independent labels even beside an obsolete grouped label in one action list", async () => {
      const old = messageFor("combined-history");
      const newer = {
        ...messageFor("newer"),
        threadId: old.threadId,
        internalDate: String(Number(old.internalDate) + 1000),
      };
      vi.mocked(provider.getMessagesBatch).mockResolvedValue([old]);
      vi.mocked(provider.getThreadMessages).mockResolvedValue([newer, old]);
      await save(([receipt, notification]) => [
        { ...receipt, exclusiveGroup: "Priority", enabled: false },
        { ...notification, exclusiveGroup: "Priority", enabled: false },
        {
          ...receipt,
          id: "mixed",
          name: "Mixed",
          actions: [
            { kind: "mail.label", label: "RECEIPT" },
            { kind: "mail.label", label: "Purchases" },
          ],
        },
      ]);
      app.bulk.mockImplementation(async ({ prompt }) => {
        const offered: { name: string }[] = JSON.parse(prompt).rules;
        return {
          object: {
            assignments: [
              {
                emailIndex: 0,
                ruleIndexes: [offered.findIndex((r) => r.name === "Mixed")],
              },
            ],
          },
        };
      });
      const input = { emailAccount, logger, provider, messageIds: [old.id] };
      expect((await tagBackfillBatch(input)).failedIds).toEqual([]);
      expect(app.labels.mock.calls.map(([args]) => args.labelName)).toEqual([
        "Purchases",
      ]);
      expect(provider.removeThreadLabels).not.toHaveBeenCalled();
      expect((await tagBackfillBatch(input)).aiBatchSize).toBe(0);
      expect(app.labels).toHaveBeenCalledTimes(1);
    });
    test("history ignores obsolete group winners but keeps other categories and honors per-group order", async () => {
      const old = messageFor("old");
      const fresh = {
        ...messageFor("fresh"),
        threadId: old.threadId,
        internalDate: String(Number(old.internalDate) + 1000),
      };
      const messages = [old, fresh];
      vi.mocked(provider.getMessagesBatch).mockResolvedValue(messages);
      vi.mocked(provider.getThreadMessages).mockResolvedValue([fresh, old]);
      await save((rows) => [rows[0], rows[1], rows[2], rows[4]]);
      app.bulk.mockImplementation(async (request) => {
        const offered = JSON.parse(request.prompt).rules;
        return {
          object: {
            assignments: messages.map((_, emailIndex) => ({
              emailIndex,
              ruleIndexes: offered
                .flatMap((r: { name: string }, i: number) =>
                  r.name === "COLD_EMAIL" ? [] : [i],
                )
                .reverse(),
            })),
          },
        };
      });
      const input = {
        emailAccount,
        logger,
        provider,
        messageIds: messages.map((m) => m.id),
      };
      const result = await tagBackfillBatch(input);
      expect(result.failedIds).toEqual([]);
      expect(
        app.labels.mock.calls
          .map(([args]) => [args.messageId, args.labelName])
          .sort(),
      ).toEqual([
        ["fresh", "NOTIFICATION"],
        ["fresh", "RECEIPT"],
        ["fresh", "TO_REPLY"],
        ["old", "NOTIFICATION"],
        ["old", "RECEIPT"],
      ]);
      expect(provider.removeThreadLabels).toHaveBeenCalledExactlyOnceWith(
        old.threadId,
        ["existing-FYI"],
      );
      expect(app.bulk).toHaveBeenCalledTimes(1);
      expect(app.draft).not.toHaveBeenCalled();
      expect(provider.sendEmail).not.toHaveBeenCalled();
      expect((await tagBackfillBatch(input)).aiBatchSize).toBe(0);
      expect(app.labels).toHaveBeenCalledTimes(5);
    });
    test("uses edited history labels only, in a single batch, and resumes without reclassification", async () => {
      const messages = Array.from({ length: 10 }, (_, i) =>
        messageFor(`history${i}`),
      );
      vi.mocked(provider.getMessagesBatch).mockResolvedValue(messages);
      await save((r) => [{ ...r[0], prompt: "Only vendor receipts" }, r[2]]);
      app.bulk.mockImplementation(async (request) => {
        const offered = JSON.parse(request.prompt).rules;
        return {
          object: {
            assignments: messages.map((_, emailIndex) => ({
              emailIndex,
              ruleIndexes: [
                offered.findIndex(
                  (r: { name: string }) => r.name === "RECEIPT",
                ),
                offered.findIndex(
                  (r: { name: string }) => r.name === "TO_REPLY",
                ),
              ],
            })),
          },
        };
      });
      const input = {
        emailAccount,
        logger,
        provider,
        messageIds: messages.map((m) => m.id),
      };
      expect((await tagBackfillBatch(input)).aiBatchSize).toBe(10);
      expect((await tagBackfillBatch(input)).aiBatchSize).toBe(0);
      expect(app.bulk).toHaveBeenCalledTimes(1);
      expect(
        JSON.parse(app.bulk.mock.calls[0][0].prompt).rules.map(
          (r: { description: string }) => r.description,
        ),
      ).toContain("Only vendor receipts");
      expect(app.labels).toHaveBeenCalledTimes(20);
      expect(app.draft).not.toHaveBeenCalled();
      expect(app.track).not.toHaveBeenCalled();
      expect(provider.sendEmail).not.toHaveBeenCalled();
    });
  },
);
