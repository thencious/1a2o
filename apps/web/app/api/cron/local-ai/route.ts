import { NextResponse } from "next/server";
import { z } from "zod";
import { withError } from "@/utils/middleware";
import { isValidInternalApiKey } from "@/utils/internal-api";
import prisma from "@/utils/prisma";
import { createEmailProvider } from "@/utils/email/provider";
import { ActionType, SystemType } from "@/generated/prisma/enums";
import { canonicalizeEmailAddress } from "@/utils/email";
import { recoveryWindow } from "@/utils/automation/delivery-window";
import { incomingMailRules } from "@/utils/rule/incoming";
import { internalDateToDate } from "@/utils/date";

// ID-only polling shares this route with the much less frequent rule actions.
const loadRuleSetup = () =>
  Promise.all([
    import("@/utils/rule/consts"),
    import("@/utils/rule/rule"),
    import("@/utils/label/resolve-label"),
    import("@/utils/categories"),
  ]);
const loadBatchTagging = () => import("@/utils/ai/choose-rule/batch-tagging");
const loadRuleRunner = () => import("@/utils/ai/choose-rule/run-rules");
const loadSenderCategory = () =>
  import("@/utils/categorize/senders/categorize");

export const maxDuration = 300;

const bodySchema = z.object({
  operation: z.enum(["setup", "scan", "arrivals", "process", "tag-batch"]),
  emailAccountId: z.string().min(1),
  cursor: z.string().optional(),
  messageId: z.string().optional(),
  messageIds: z.array(z.string().min(1)).min(1).max(10).optional(),
  after: z.number().nonnegative().optional(),
});

// The local scheduler calls the same rule and draft pipeline used by webhooks.
// It needs neither a public tunnel nor a browser session.
export const POST = withError("cron/local-ai", async (request) => {
  if (!isValidInternalApiKey(request.headers, request.logger))
    return new Response("Unauthorized", { status: 401 });
  const body = bodySchema.parse(await request.json());
  const emailAccount = await prisma.emailAccount.findUnique({
    where: { id: body.emailAccountId },
    include: {
      user: { select: { aiProvider: true, aiModel: true, aiApiKey: true } },
      account: { select: { provider: true, disconnectedAt: true } },
    },
  });
  if (!emailAccount || emailAccount.account.disconnectedAt)
    return NextResponse.json(
      { error: "Account is not connected" },
      { status: 409 },
    );
  const provider = await createEmailProvider({
    emailAccountId: emailAccount.id,
    provider: emailAccount.account.provider,
    logger: request.logger,
  });

  if (body.operation === "arrivals" && provider.getIncomingMessageIds) {
    if (body.after === undefined)
      return NextResponse.json(
        { error: "Arrival cutoff required" },
        { status: 400 },
      );
    const page = await provider.getIncomingMessageIds({
      after: new Date(body.after),
      pageToken: body.cursor,
    });
    const receivedAt = Date.now();
    return NextResponse.json({
      messages: page.messages.map((message) => ({ ...message, receivedAt })),
      nextCursor: page.nextPageToken ?? null,
    });
  }

  if (body.operation === "setup") {
    const [
      { getRuleConfig, STANDARD_CATEGORY_SYSTEM_TYPES },
      { upsertSystemRule },
      { resolveLabelNameAndId },
      { defaultCategory },
    ] = await loadRuleSetup();
    const types = [
      ...STANDARD_CATEGORY_SYSTEM_TYPES,
      SystemType.FYI,
      SystemType.AWAITING_REPLY,
      SystemType.ACTIONED,
    ];
    for (const systemType of types) {
      const config = getRuleConfig(systemType);
      let rule = await prisma.rule.findUnique({
        where: {
          emailAccountId_systemType: {
            emailAccountId: emailAccount.id,
            systemType,
          },
        },
        include: { actions: true },
      });
      if (!rule) {
        const label = await resolveLabelNameAndId({
          emailProvider: provider,
          label: config.label,
        });
        if (!label.label || !label.labelId)
          throw new Error("Could not resolve automation label");
        rule = await upsertSystemRule({
          emailAccountId: emailAccount.id,
          name: config.name,
          instructions: config.instructions,
          systemType,
          runOnThreads: config.runOnThreads,
          enabled: true,
          actions: [{ type: ActionType.LABEL, ...label }],
          logger: request.logger,
        });
      }
      if (
        systemType === SystemType.TO_REPLY &&
        !rule.actions.some((action) => action.type === ActionType.DRAFT_EMAIL)
      ) {
        await prisma.action.create({
          data: {
            type: ActionType.DRAFT_EMAIL,
            ruleId: rule.id,
            emailAccountId: emailAccount.id,
          },
        });
      }
    }
    await prisma.category.createMany({
      data: Object.values(defaultCategory).map(({ name, description }) => ({
        name,
        description,
        emailAccountId: emailAccount.id,
      })),
      skipDuplicates: true,
    });
    await prisma.emailAccount.update({
      where: { id: emailAccount.id },
      data: {
        autoCategorizeSenders: true,
        followUpAutoDraftEnabled: true,
        multiRuleSelectionEnabled: true,
        timezone: emailAccount.timezone ?? "UTC",
      },
    });
    return NextResponse.json({ configured: true, ruleCount: types.length });
  }

  if (body.operation === "scan" || body.operation === "arrivals") {
    const page = await provider.getMessagesWithPagination({
      format: "metadata",
      maxResults: 10,
      pageToken: body.cursor,
      inboxOnly: false,
      includeDrafts: false,
      after: body.after === undefined ? undefined : new Date(body.after),
    });
    return NextResponse.json({
      messages: page.messages
        .filter((message) => !provider.isSentMessage(message))
        .map((message) => {
          const receivedAt = internalDateToDate(message.internalDate, {
            fallbackToNow: false,
          }).getTime();
          if (!Number.isFinite(receivedAt))
            throw new Error("Provider returned an invalid email arrival time");
          return { id: message.id, threadId: message.threadId, receivedAt };
        }),
      nextCursor: page.nextPageToken ?? null,
    });
  }

  if (body.operation === "tag-batch") {
    if (!body.messageIds)
      return NextResponse.json(
        { error: "Batch IDs required" },
        { status: 400 },
      );
    const { tagBackfillBatch } = await loadBatchTagging();
    return NextResponse.json(
      await tagBackfillBatch({
        emailAccount,
        messageIds: body.messageIds,
        provider,
        logger: request.logger,
      }),
    );
  }

  if (!body.messageId)
    return NextResponse.json({ error: "Message ID required" }, { status: 400 });
  const existing = await prisma.executedRule.findFirst({
    where: {
      emailAccountId: emailAccount.id,
      messageId: body.messageId,
      status: { in: ["APPLIED", "SKIPPED", "APPLYING"] },
      // Workspace actions create mail activity too. Only an actual mailbox
      // rule or a recorded no-match should stop classification.
      OR: [
        { ruleId: { not: null } },
        { status: "SKIPPED", automated: true, actionItems: { none: {} } },
      ],
    },
    select: { id: true },
  });
  if (existing) {
    const { hasPendingDelivery } = await import(
      "@/utils/automation/mail-delivery"
    );
    if (!(await hasPendingDelivery(emailAccount, body.messageId)))
      return NextResponse.json({ processed: true, existing: true });
  }
  const message = await provider.getMessage(body.messageId);
  if (provider.isSentMessage(message))
    return NextResponse.json({ processed: true, outbound: true });
  const rules = incomingMailRules(
    await prisma.rule.findMany({
      where: { emailAccountId: emailAccount.id, enabled: true, automate: true },
      include: { actions: true },
    }),
    message.internalDate,
    "desktop",
  );
  const { runRules } = await loadRuleRunner();
  const results = await runRules({
    ...(existing && { resumeOnly: true }),
    emailAccount,
    provider,
    message,
    rules,
    isTest: false,
    modelType: "economy",
    logger: request.logger,
    // Catch-up must not create new reply drafts to ancient conversations.
    skipDraftReplies:
      Date.now() - internalDateToDate(message.internalDate).getTime() >
      recoveryWindow,
  });
  const sender = canonicalizeEmailAddress(message.headers.from);
  if (sender && emailAccount.autoCategorizeSenders) {
    const known = await prisma.newsletter.findFirst({
      where: {
        emailAccountId: emailAccount.id,
        email: { equals: sender, mode: "insensitive" },
        categoryId: { not: null },
      },
      select: { id: true },
    });
    if (!known) {
      const { categorizeSender } = await loadSenderCategory();
      await categorizeSender(sender, emailAccount, provider);
    }
  }
  return NextResponse.json({
    processed: results.every(
      (result) => result.status === "APPLIED" || result.status === "SKIPPED",
    ),
    outcomes: results.map((result) => ({
      status: result.status,
      rule: result.rule?.name ?? null,
    })),
  });
});
