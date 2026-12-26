import {
  withInboxDelivery,
  type DeliveryAttempt,
} from "@/utils/automation/mail-delivery";
import { ownsWorkspace, mailboxBook } from "@/utils/automation/workspace-store";
import {
  planInboxDelivery,
  runInboxStep,
  sameSenderCondition,
} from "@/utils/automation/mail-intake";
import { isMailOperation, mailFields } from "@/utils/automation/action-catalog";
import { runInOrder } from "@/utils/automation/rule-execution";
import { selectInRuleOrder } from "@/utils/automation/rule-priority";
import { sortRulesByCanonicalOrder } from "@/utils/rule/sort";
import { senderLearningEnabled } from "@/utils/rule/pattern-preference";
import { mailRuleDispatcher } from "@/utils/automation/mail-dispatch";
import { after } from "next/server";
import type { ParsedMessage, RuleWithActions } from "@/utils/types";
import {
  ActionType,
  LogicalOperator,
  ExecutedRuleStatus,
  GroupItemSource,
  SystemType,
} from "@/generated/prisma/enums";
import type { Prisma, Rule } from "@/generated/prisma/client";
import type { ActionItem } from "@/utils/ai/types";
import { findMatchingRules } from "@/utils/ai/choose-rule/match-rules";
import {
  getActionItemsWithAiArgs,
  type EmailAccountForDrafting,
} from "@/utils/ai/choose-rule/choose-args";
import { executeAct } from "@/utils/ai/choose-rule/execute";
import prisma from "@/utils/prisma";
import { withPrismaRetry } from "@/utils/prisma-retry";
import type {
  MatchReason,
  RuleSelectionMetadata,
} from "@/utils/ai/choose-rule/types";
import { serializeMatchReasons } from "@/utils/ai/choose-rule/types";
import { sanitizeActionFields } from "@/utils/action-item";
import { extractEmailAddress } from "@/utils/email";
import { filterNullProperties } from "@/utils";
import { analyzeSenderPattern } from "@/utils/ai/choose-rule/analyze-sender-pattern";
import { FIRST_TIME_EVENTS, trackFirstTimeEvent } from "@/utils/posthog";
import {
  scheduleDelayedActions,
  cancelScheduledActions,
} from "@/utils/scheduled-actions/scheduler";
import groupBy from "lodash/groupBy";
import type { EmailProvider } from "@/utils/email/types";
import type { ModelType } from "@/utils/llms/model";
import {
  CONVERSATION_STATUS_TYPES,
  CONVERSATION_TRACKING_INSTRUCTIONS,
  CONVERSATION_TRACKING_META_RULE_ID,
  isConversationStatusType,
} from "@/utils/reply-tracker/conversation-status-config";
import {
  determineConversationStatus,
  updateThreadTrackers,
} from "@/utils/reply-tracker/handle-conversation-status";
import { applyProviderLabelGroup } from "@/utils/reply-tracker/label-helpers";
import { shouldLearnAiSenderPatterns } from "@/utils/rule/ai-sender-pattern-learning";
import {
  hasIncludePatternOnAnotherRule,
  saveLearnedPattern,
} from "@/utils/rule/learned-patterns";
import { internalDateToDate } from "@/utils/date";
import { ConditionType } from "@/utils/config";
import type { Logger } from "@/utils/logger";
import {
  getBlockedLowTrustStaticFromActionTypes,
  LOW_TRUST_STATIC_FROM_OUTBOUND_MESSAGE,
} from "@/utils/rule/static-from-risk";
import {
  isDraftReplyActionType,
  isMessagingChannelActionType,
  isMessagingDraftActionType,
} from "@/utils/actions/draft-reply";

const MODULE = "ai/choose-rule";

export type RunRulesResult = {
  rule?: Pick<
    Rule,
    | "id"
    | "name"
    | "systemType"
    | "instructions"
    | "groupId"
    | "from"
    | "to"
    | "subject"
    | "body"
    | "conditionalOperator"
  > | null;
  actionItems?: ActionItem[];
  reason?: string | null;
  status: ExecutedRuleStatus;
  matchReasons?: MatchReason[];
  selectionMetadata?: RuleSelectionMetadata;
  existing?: boolean;
  createdAt: Date;
};

type RuleRequest = {
  provider: EmailProvider;
  message: ParsedMessage;
  rules: RuleWithActions[];
  emailAccount: EmailAccountForDrafting;
  isTest: boolean;
  modelType: ModelType;
  logger: Logger;
  skipArchive?: boolean;
  skipDraftReplies?: boolean;
  resumeOnly?: boolean;
};

export async function runRules(input: RuleRequest): Promise<RunRulesResult[]> {
  const { emailAccount, message, isTest } = input;
  if (isTest || !ownsWorkspace(emailAccount.userId)) return deliver(input);
  return withInboxDelivery(
    emailAccount,
    message.id,
    !!input.resumeOnly,
    (attempt) => deliver(input, attempt),
  );
}

async function deliver(
  {
    provider,
    message,
    rules,
    emailAccount,
    isTest,
    modelType,
    logger,
    skipArchive,
    skipDraftReplies,
  }: RuleRequest,
  attempt?: DeliveryAttempt,
): Promise<RunRulesResult[]> {
  const pending = attempt?.pending;
  const batchTimestamp = new Date(pending?.at ?? Date.now());
  const book = await mailboxBook(emailAccount.userId, rules);
  // Ownership is based on the import ledger, never enabled state. Deleting,
  // pausing or retargeting a workflow must not reactivate its provider row.
  const retained = pending
    ? []
    : book?.mailOrigins
      ? rules.filter((r) => !Object.hasOwn(book.mailOrigins!, r.id))
      : rules;
  const { regularRules, conversationRules } =
    prepareRulesWithMetaRule(retained);

  const learning =
    !pending && (await senderLearningEnabled(emailAccount.userId));
  const results = pending
    ? { matches: [], reasoning: "", selectionMetadata: undefined }
    : await findMatchingRules({
        learning,
        rules: regularRules,
        message,
        emailAccount,
        provider,
        modelType,
        logger,
      });

  const calendarAwareMatches = ensureConversationRuleForAiCalendarMatch({
    conversationRules,
    regularRules,
    matches: results.matches,
    logger,
  });

  // Auto-reapply conversation tracking for thread continuity
  const conversationAwareMatches = await ensureConversationRuleContinuity({
    emailAccountId: emailAccount.id,
    threadId: message.threadId,
    conversationRules,
    regularRules,
    matches: calendarAwareMatches,
    logger,
  });

  // Separate regular matches from conversation meta-rule
  const regularMatches = conversationAwareMatches.filter(
    (m) => !isConversationRule(m.rule.id),
  );
  const conversationMatch = conversationAwareMatches.find((m) =>
    isConversationRule(m.rule.id),
  );

  // Resolve conversation meta-rule to actual rule (e.g., TO_REPLY)
  const matchesWithFlags: {
    rule: RuleWithActions;
    matchReasons?: MatchReason[];
    resolvedReason?: string;
    isConversationRule: boolean;
  }[] = regularMatches.map((m) => ({
    ...m,
    isConversationRule: false,
  }));

  let skippedConversationReason: string | undefined;

  if (conversationMatch) {
    const { rule, reason } = await determineConversationStatus({
      conversationRules,
      message,
      emailAccount,
      provider,
      modelType,
      isTest,
    });
    if (rule) {
      matchesWithFlags.push({
        rule,
        matchReasons: conversationMatch.matchReasons,
        resolvedReason: reason,
        isConversationRule: true,
      });
    } else {
      // Track why conversation rule was skipped (e.g., determined FYI but rule disabled)
      skippedConversationReason = reason;
    }
  }

  const unique = mergeMatchEvidence(matchesWithFlags);
  const executableMatches = skipDraftReplies
    ? removeDraftReplyActionsFromMatches(unique)
    : unique;
  // Preserve the existing draft owner (including fixed replies and channel
  // attribution). Execution order must never move a draft to a different rule.
  const limited = limitDraftEmailActions(executableMatches, logger);
  const byId = new Map(limited.map((match) => [match.rule.id, match]));
  const finalMatches = selectInRuleOrder(
    sortRulesByCanonicalOrder(retained),
    (rule) => byId.has(rule.id),
  ).map((rule) => byId.get(rule.id)!);

  logger.trace("Matching rule", () => ({
    module: MODULE,
    results: finalMatches.map(filterNullProperties),
  }));

  const cold = finalMatches.some(
    (m) => m.rule.systemType === SystemType.COLD_EMAIL,
  );
  const delivery =
    book && !cold
      ? await planInboxDelivery({
          pending,
          book,
          records: rules,
          delivery: {
            account: emailAccount,
            provider,
            message,
            timestamp: batchTimestamp,
            direction: "Incoming",
          },
          preview: isTest,
          learning,
          logger,
          skipArchive,
          skipDraftReplies:
            skipDraftReplies ||
            finalMatches.some((m) =>
              m.rule.actions.some((a) => isDraftReplyActionType(a.type)),
            ),
        })
      : undefined;
  const steps = delivery?.steps ?? [];
  if (delivery?.failure && book) {
    await runInOrder(
      steps,
      async (step) => (await runInboxStep(step, book, logger)).status,
    );
    throw delivery.failure.error;
  }
  if (!finalMatches.length && !steps.length) {
    if (pending) return [];
    const reason =
      skippedConversationReason ||
      results.reasoning ||
      "No automations matched";
    if (!isTest) {
      await withPrismaRetry(
        () =>
          prisma.executedRule.create({
            data: {
              threadId: message.threadId,
              messageId: message.id,
              automated: true,
              reason,
              matchMetadata: undefined,
              status: ExecutedRuleStatus.SKIPPED,
              emailAccount: { connect: { id: emailAccount.id } },
            },
          }),
        { logger },
      );
    }

    return [
      {
        rule: null,
        reason,
        status: ExecutedRuleStatus.SKIPPED,
        selectionMetadata: results.selectionMetadata,
        createdAt: batchTimestamp,
      },
    ];
  }

  const executedRules: RunRulesResult[] = [];
  const queuedSenderPatternAnalyses = new Set<string>();

  for (const result of finalMatches) {
    const ruleToExecute = result.rule;
    const reasonToUse = result.resolvedReason || results.reasoning;

    if (learning && !result.isConversationRule) {
      analyzeSenderPatternIfAiMatch({
        isTest,
        result,
        message,
        emailAccount,
        modelType,
        queuedSenderPatternAnalyses,
        logger,
      });
    }

    const executedRule = await executeMatchedRule(
      ruleToExecute,
      message,
      emailAccount,
      provider,
      reasonToUse,
      result.matchReasons,
      isTest,
      modelType,
      batchTimestamp,
      logger,
      learning,
      skipArchive,
      skipDraftReplies,
    );

    executedRules.push({
      ...executedRule,
      selectionMetadata: results.selectionMetadata,
      status:
        executedRule.status ||
        executedRule.executedRule?.status ||
        ExecutedRuleStatus.APPLIED,
    });
  }

  if (book && steps.length) {
    await attempt?.start(batchTimestamp, book, steps);
    const grouped = new Map<string, RunRulesResult>();
    await runInOrder(steps, async (step) => {
      const { origin, reasons } = step.delivery;
      const definition = book.rules.find((r) => r.id === step.ruleId)!;
      let result = grouped.get(definition.id);
      if (!result) {
        result = {
          rule: {
            id: definition.id,
            name: definition.name,
            instructions: definition.prompt ?? null,
            systemType: origin?.systemType ?? null,
            groupId: origin?.groupId ?? null,
            from: null,
            to: null,
            subject: null,
            body: null,
            conditionalOperator: LogicalOperator.AND,
          },
          status: ExecutedRuleStatus.SKIPPED,
          reason: "Matched workspace automation",
          createdAt: batchTimestamp,
          matchReasons: reasons,
          actionItems: [],
        };
        grouped.set(definition.id, result);
        if (
          learning &&
          origin &&
          !isTest &&
          definition.promptSteps?.includes("match") &&
          sameSenderCondition(definition, origin)
        ) {
          await analyzeSenderPatternIfAiMatch({
            isTest,
            result: { rule: origin, matchReasons: reasons },
            message,
            emailAccount,
            modelType,
            queuedSenderPatternAnalyses,
            logger,
          });
        }
      }
      const outcome = isTest
        ? undefined
        : await runInboxStep(step, book, logger);
      const status =
        outcome?.status === "duplicate"
          ? outcome.previousStatus
          : outcome?.status;
      if (!outcome || status === "done" || status === "draft") {
        if (result.status !== ExecutedRuleStatus.ERROR)
          result.status = ExecutedRuleStatus.APPLIED;
        const { kind, label } = step.action;
        if (isMailOperation(kind))
          result.actionItems!.push({
            id: step.key,
            type: mailFields(kind).type,
            label,
          });
      } else if (status === "skipped" || status === "dismissed") {
        if (result.status !== ExecutedRuleStatus.ERROR)
          result.reason = outcome.detail;
      } else {
        result.status = ExecutedRuleStatus.ERROR;
        result.reason =
          outcome.detail ?? "An earlier attempt was not confirmed.";
      }
      return outcome?.status;
    });
    executedRules.push(...grouped.values());
  }
  return executedRules;
}

// A preset, sender history and AI can identify the same rule. Keep all the
// evidence on one execution, before choosing the owner of the draft.
function mergeMatchEvidence<
  T extends { rule: RuleWithActions; matchReasons?: MatchReason[] },
>(matches: T[]): T[] {
  const byId = new Map<string, T>();
  for (const match of matches) {
    const prior = byId.get(match.rule.id);
    byId.set(
      match.rule.id,
      prior
        ? {
            ...prior,
            matchReasons: [
              ...(prior.matchReasons ?? []),
              ...(match.matchReasons ?? []),
            ],
          }
        : match,
    );
  }
  return [...byId.values()];
}

function prepareRulesWithMetaRule(rules: RuleWithActions[]): {
  regularRules: RuleWithActions[];
  conversationRules: RuleWithActions[];
} {
  // Separate conversation status rules from regular rules
  const conversationRules = rules.filter((r) =>
    isConversationStatusType(r.systemType),
  );
  const regularRules = rules.filter(
    (r) => !isConversationStatusType(r.systemType),
  );

  // If any conversation status rules are enabled, create a meta-rule
  if (conversationRules.some((r) => r.enabled)) {
    const template = conversationRules[0];

    const metaRule = {
      ...template,
      id: CONVERSATION_TRACKING_META_RULE_ID,
      name: "Conversations",
      instructions: CONVERSATION_TRACKING_INSTRUCTIONS,
      enabled: true,
      runOnThreads: true,
      systemType: null,
      actions: [],
    };

    regularRules.push(metaRule);
  }

  return { regularRules, conversationRules };
}

export function ensureConversationRuleForAiCalendarMatch<
  T extends { rule: RuleWithActions; matchReasons?: MatchReason[] },
>({
  conversationRules,
  regularRules,
  matches,
  logger,
}: {
  conversationRules: RuleWithActions[];
  regularRules: RuleWithActions[];
  matches: T[];
  logger: Logger;
}): T[] {
  if (!conversationRules.some((rule) => rule.enabled)) {
    return matches;
  }

  const hasAiCalendarMatch = matches.some(
    (match) =>
      match.rule.systemType === SystemType.CALENDAR &&
      !match.matchReasons?.some(
        (reason) =>
          reason.type === ConditionType.PRESET &&
          reason.systemType === SystemType.CALENDAR,
      ) &&
      match.matchReasons?.some((reason) => reason.type === ConditionType.AI),
  );

  if (!hasAiCalendarMatch) {
    return matches;
  }

  if (matches.some((match) => isConversationRule(match.rule.id))) {
    return matches;
  }

  const metaRule = regularRules.find((rule) => isConversationRule(rule.id));
  if (!metaRule) {
    return matches;
  }

  logger.info("Adding conversation meta rule for AI-selected calendar match", {
    module: MODULE,
  });

  return [
    ...matches,
    {
      rule: metaRule,
      matchReasons: [{ type: ConditionType.STATIC }],
    } as T,
  ];
}

async function executeMatchedRule(
  rule: RuleWithActions,
  message: ParsedMessage,
  emailAccount: EmailAccountForDrafting,
  client: EmailProvider,
  reason: string | undefined,
  matchReasons: MatchReason[] | undefined,
  isTest: boolean,
  modelType: ModelType,
  batchTimestamp: Date,
  logger: Logger,
  learning: boolean,
  skipArchive?: boolean,
  skipDraftReplies?: boolean,
) {
  const blockedActionTypes = getBlockedLowTrustStaticFromActionTypes(
    rule.from,
    rule.actions.map((action) => action.type),
  );

  let actionItems: Awaited<ReturnType<typeof getActionItemsWithAiArgs>> = [];

  if (blockedActionTypes.length < rule.actions.length) {
    actionItems = await getActionItemsWithAiArgs({
      message,
      emailAccount,
      selectedRule: rule,
      client,
      modelType,
      logger,
      isTest,
    });

    if (blockedActionTypes.length) {
      const blockedSet = new Set(blockedActionTypes);
      actionItems = actionItems.filter((item) => !blockedSet.has(item.type));
    }
  }

  if (skipArchive) {
    actionItems = actionItems.filter(
      (item) => item.type !== ActionType.ARCHIVE,
    );
  }

  actionItems = removeUnconfiguredMessagingChannelActions({
    actionItems,
    logger,
  });

  const skippedDraftOnlyRule = skipDraftReplies && rule.actions.length === 0;
  if (
    actionItems.length === 0 &&
    (blockedActionTypes.length || skippedDraftOnlyRule)
  ) {
    const skipReason = skippedDraftOnlyRule
      ? "Draft replies were disabled for this bulk run"
      : LOW_TRUST_STATIC_FROM_OUTBOUND_MESSAGE;
    const reasonToUse = reason ? `${reason}. ${skipReason}` : skipReason;
    let executedRule = null;

    if (!isTest) {
      executedRule = await prisma.executedRule.create({
        data: {
          messageId: message.id,
          threadId: message.threadId,
          automated: true,
          status: ExecutedRuleStatus.SKIPPED,
          reason: reasonToUse,
          matchMetadata: serializeMatchReasons(matchReasons),
          rule: rule?.id ? { connect: { id: rule.id } } : undefined,
          emailAccount: { connect: { id: emailAccount.id } },
          createdAt: batchTimestamp,
        },
      });
    }

    return {
      rule,
      actionItems: [],
      executedRule,
      reason: reasonToUse,
      status: ExecutedRuleStatus.SKIPPED,
      matchReasons,
      createdAt: batchTimestamp,
    };
  }

  const { immediateActions, delayedActions } = groupBy(actionItems, (item) =>
    item.delayInMinutes != null && item.delayInMinutes > 0
      ? "delayedActions"
      : "immediateActions",
  );

  if (isTest) {
    return {
      rule,
      actionItems,
      executedRule: null,
      reason,
      matchReasons,
      createdAt: batchTimestamp,
    };
  }

  const executedRule: Prisma.ExecutedRuleGetPayload<{
    include: { actionItems: true };
  }> = await withPrismaRetry(
    () =>
      prisma.executedRule.create({
        data: {
          actionItems: {
            createMany: {
              data:
                // Only save immediate actions as ExecutedActions
                immediateActions?.map((item) => {
                  const {
                    delayInMinutes: _delayInMinutes,
                    ...executedActionFields
                  } = sanitizeActionFields(item);
                  return {
                    ...executedActionFields,
                    staticAttachments:
                      item.staticAttachments != null
                        ? (item.staticAttachments as Prisma.InputJsonValue)
                        : undefined,
                    integrationArgs:
                      item.integrationArgs != null
                        ? (item.integrationArgs as Prisma.InputJsonValue)
                        : undefined,
                    selectedAttachments:
                      item.selectedAttachments != null
                        ? (item.selectedAttachments as Prisma.InputJsonValue)
                        : undefined,
                    draftModelProvider: item.draftModelProvider ?? null,
                    draftModelName: item.draftModelName ?? null,
                    draftPipelineVersion: isDraftReplyActionType(item.type)
                      ? (item.draftPipelineVersion ?? null)
                      : null,
                    draftContextMetadata:
                      isDraftReplyActionType(item.type) &&
                      item.draftContextMetadata
                        ? (item.draftContextMetadata as Prisma.InputJsonValue)
                        : undefined,
                  };
                }) || [],
            },
          },
          messageId: message.id,
          threadId: message.threadId,
          automated: true,
          status: ExecutedRuleStatus.APPLYING, // Changed from PENDING - rules are now always automated
          reason,
          matchMetadata: serializeMatchReasons(matchReasons),
          rule: rule?.id ? { connect: { id: rule.id } } : undefined,
          emailAccount: { connect: { id: emailAccount.id } },
          createdAt: batchTimestamp, // Use batch timestamp for grouping
        },
        include: { actionItems: true },
      }),
    { logger },
  );

  after(() =>
    trackFirstTimeEvent({
      emailAccountId: emailAccount.id,
      event: FIRST_TIME_EVENTS.FIRST_AUTOMATED_RULE_RUN,
    }),
  );

  // Re-saving a pattern that was itself the match teaches us nothing, and it would
  // overwrite how the pattern was originally learned. Taking a message out of junk
  // relies on that provenance to undo what junking it taught us.
  if (
    learning &&
    rule.systemType === SystemType.COLD_EMAIL &&
    !matchReasons?.some(
      (matchReason) => matchReason.type === ConditionType.LEARNED_PATTERN,
    ) &&
    shouldLearnAiSenderPatterns({
      user: emailAccount.user,
      modelType,
    })
  ) {
    // Learning is best-effort; the rule's actions below must still run.
    try {
      // A sender another enabled rule already files isn't cold outreach to this
      // user. Pinning them here would outrank that rule on every later email,
      // without the cold-email checks running again.
      const claimedByAnotherRule = await hasIncludePatternOnAnotherRule({
        emailAccountId: emailAccount.id,
        from: message.headers.from,
        ruleId: rule.id,
      });

      if (claimedByAnotherRule) {
        logger.info(
          "Skipping cold email pattern for a sender another rule files",
        );
      } else if (await senderLearningEnabled(emailAccount.userId)) {
        await saveLearnedPattern({
          emailAccountId: emailAccount.id,
          from:
            extractEmailAddress(message.headers.from) || message.headers.from,
          ruleId: rule.id,
          logger,
          reason,
          messageId: message.id,
          threadId: message.threadId,
          source: GroupItemSource.AI,
        });
      }
    } catch (error) {
      logger.error("Failed to learn cold email sender pattern", { error });
    }
  }

  if (isConversationStatusType(rule.systemType)) {
    await updateThreadTrackers({
      emailAccountId: emailAccount.id,
      threadId: message.threadId,
      messageId: message.id,
      sentAt: internalDateToDate(message.internalDate),
      status: rule.systemType,
    });
  }

  let finalStatus: ExecutedRuleStatus | undefined;

  if (executedRule) {
    if (delayedActions?.length > 0) {
      // Cancels existing scheduled actions to avoid duplicates
      await cancelScheduledActions({
        emailAccountId: emailAccount.id,
        messageId: message.id,
        threadId: message.threadId,
        ruleId: rule.id,
        reason: "Superseded by new automation execution",
      });
      await scheduleDelayedActions({
        executedRuleId: executedRule.id,
        actionItems: delayedActions,
        messageId: message.id,
        threadId: message.threadId,
        emailAccountId: emailAccount.id,
      });
    }

    // Execute immediate actions if any
    if (immediateActions?.length > 0) {
      finalStatus = await executeAct({
        dispatch: mailRuleDispatcher(executedRule.actionItems.length),
        client,
        emailAccount: {
          email: emailAccount.email,
          id: emailAccount.id,
          userId: emailAccount.userId,
        },
        logger,
        executedRule,
        message,
      });
      if (
        finalStatus === ExecutedRuleStatus.APPLIED &&
        !ownsWorkspace(emailAccount.userId) &&
        isConversationStatusType(rule.systemType) &&
        immediateActions.some((a) => a.type === ActionType.LABEL)
      ) {
        await applyProviderLabelGroup({
          emailAccountId: emailAccount.id,
          threadId: message.threadId,
          systemType: rule.systemType,
          provider: client,
          logger,
        });
      }
    } else if (!delayedActions?.length) {
      // No actions at all (neither immediate nor delayed), mark as applied
      await withPrismaRetry(
        () =>
          prisma.executedRule.update({
            where: { id: executedRule.id },
            data: { status: ExecutedRuleStatus.APPLIED },
          }),
        { logger },
      );
      finalStatus = ExecutedRuleStatus.APPLIED;
    }
  }

  // Note: If there are ONLY delayed actions (no immediate), status stays APPLYING
  // and will be updated to APPLIED by checkAndCompleteExecutedRule() when scheduled actions finish
  return {
    rule,
    actionItems,
    executedRule,
    reason,
    matchReasons,
    status: finalStatus,
    createdAt: batchTimestamp,
  };
}

function removeUnconfiguredMessagingChannelActions<
  TAction extends {
    id: string;
    type: ActionType;
    messagingChannelId?: string | null;
  },
>({ actionItems, logger }: { actionItems: TAction[]; logger: Logger }) {
  return actionItems.filter((action) => {
    if (!isMessagingChannelActionType(action.type)) return true;
    if (action.messagingChannelId?.trim()) return true;

    logger.warn("Skipping messaging channel action without channel", {
      actionId: action.id,
      actionType: action.type,
    });

    return false;
  });
}

async function analyzeSenderPatternIfAiMatch({
  isTest,
  result,
  message,
  emailAccount,
  modelType,
  queuedSenderPatternAnalyses,
  logger,
}: {
  isTest: boolean;
  result: { rule?: Rule | null; matchReasons?: MatchReason[] };
  message: ParsedMessage;
  emailAccount: EmailAccountForDrafting;
  modelType: ModelType;
  queuedSenderPatternAnalyses: Set<string>;
  logger: Logger;
}) {
  if (shouldAnalyzeSenderPattern({ isTest, result, emailAccount, modelType })) {
    const fromAddress = extractEmailAddress(message.headers.from);
    if (fromAddress) {
      const normalizedFromAddress = fromAddress.toLowerCase();
      const analysisKey = `${emailAccount.id}:${normalizedFromAddress}`;

      if (queuedSenderPatternAnalyses.has(analysisKey)) return;
      queuedSenderPatternAnalyses.add(analysisKey);

      after(async () => {
        let senderAlreadyAnalyzed = false;
        try {
          senderAlreadyAnalyzed = await isSenderPatternAlreadyAnalyzed({
            emailAccountId: emailAccount.id,
            from: normalizedFromAddress,
          });
        } catch (error) {
          logger.error("Failed to check sender pattern analyzed status", {
            error,
          });
        }

        if (senderAlreadyAnalyzed) {
          logger.trace(
            "Skipping sender pattern analysis; sender already analyzed",
          );
          return;
        }

        await analyzeSenderPattern(
          {
            emailAccountId: emailAccount.id,
            from: normalizedFromAddress,
          },
          logger,
        );
      });
    }
  }
}

function shouldAnalyzeSenderPattern({
  isTest,
  result,
  emailAccount,
  modelType,
}: {
  isTest: boolean;
  result: { rule?: Rule | null; matchReasons?: MatchReason[] };
  emailAccount: EmailAccountForDrafting;
  modelType: ModelType;
}) {
  if (isTest) return false;
  if (
    !shouldLearnAiSenderPatterns({
      user: emailAccount.user,
      modelType,
    })
  ) {
    return false;
  }
  if (!result.rule) return false;
  if (isConversationStatusType(result.rule.systemType)) return false;

  // Cold email blocker has its own AI analysis and stores senders in ColdEmail table
  // No need for learned pattern analysis
  if (result.rule.systemType === SystemType.COLD_EMAIL) return false;

  // skip if we already matched for static reasons
  // learnings only needed for rules that would run through an ai
  if (
    result.matchReasons?.some(
      (reason) =>
        reason.type === ConditionType.STATIC ||
        reason.type === ConditionType.LEARNED_PATTERN,
    )
  ) {
    return false;
  }

  return true;
}

async function isSenderPatternAlreadyAnalyzed({
  emailAccountId,
  from,
}: {
  emailAccountId: string;
  from: string;
}) {
  // Prisma's case-insensitive equality emits ILIKE, but this query needs to
  // match the partial functional index on lower(email).
  const [existingCheck] = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "Newsletter"
    WHERE "emailAccountId" = ${emailAccountId}
      AND "patternAnalyzed" = true
      AND lower("email") = lower(${from})
    LIMIT 1
  `;

  return !!existingCheck;
}

/**
 * Checks if a conversation status rule was previously applied to any email in this thread.
 */
async function checkPreviousConversationRuleInThread({
  emailAccountId,
  threadId,
}: {
  emailAccountId: string;
  threadId: string;
}): Promise<boolean> {
  const previousConversationRule = await prisma.executedRule.findFirst({
    where: {
      emailAccountId,
      threadId,
      status: ExecutedRuleStatus.APPLIED,
      rule: { systemType: { in: CONVERSATION_STATUS_TYPES } },
    },
    select: { id: true },
  });

  return !!previousConversationRule;
}

/**
 * Ensures conversation tracking continues throughout a thread.
 * If a conversation meta rule was previously applied to any email in this thread,
 * we automatically add it to matches even if the AI didn't select it.
 * This ensures conversation tracking continues consistently throughout the thread.
 *
 * Note: The meta rule is still passed to the AI (in regularRules), which may
 * influence it to select the rule naturally, but we enforce it regardless.
 *
 * Returns a new array of matches (does not mutate the input).
 *
 * @internal Exported for testing
 */
export async function ensureConversationRuleContinuity({
  emailAccountId,
  threadId,
  conversationRules,
  regularRules,
  matches,
  logger,
}: {
  emailAccountId: string;
  threadId: string;
  conversationRules: RuleWithActions[];
  regularRules: RuleWithActions[];
  matches: { rule: RuleWithActions; matchReasons?: MatchReason[] }[];
  logger: Logger;
}): Promise<{ rule: RuleWithActions; matchReasons?: MatchReason[] }[]> {
  if (conversationRules.length === 0) {
    return matches;
  }

  const hadConversationRuleInThread =
    await checkPreviousConversationRuleInThread({
      emailAccountId,
      threadId,
    });

  if (!hadConversationRuleInThread) {
    return matches;
  }

  const hasConversationMetaRuleInMatches = matches.some((match) =>
    isConversationRule(match.rule.id),
  );

  if (hasConversationMetaRuleInMatches) {
    return matches;
  }

  logger.info(
    "Automatically adding conversation meta rule due to previous application in thread",
    { module: MODULE },
  );

  // Find the meta rule in regularRules
  const metaRule = regularRules.find((r) => isConversationRule(r.id));

  if (!metaRule) {
    return matches;
  }

  return [
    ...matches,
    {
      rule: metaRule,
      matchReasons: [
        {
          type: ConditionType.STATIC,
        },
      ],
    },
  ];
}

function isConversationRule(ruleId: string): boolean {
  return ruleId === CONVERSATION_TRACKING_META_RULE_ID;
}

/**
 * Limits drafting to a single rule selection.
 * If there are multiple rules with draft reply actions, we prefer the first static
 * drafting rule (fixed content) over a fully dynamic drafting rule. Configured
 * messaging destinations from the other matched draft rules are moved onto the
 * selected draft rule so the single generated draft can still fan out to every
 * matched channel.
 */
export function limitDraftEmailActions<
  T extends { rule: RuleWithActions; matchReasons?: MatchReason[] },
>(matches: T[], logger: Logger): T[] {
  const draftCandidates = matches.flatMap((match) =>
    match.rule.actions
      .filter((action) => isDraftReplyActionType(action.type))
      .map((action) => ({
        match,
        action,
        hasFixedContent: Boolean(action.content?.trim()),
      })),
  );

  if (draftCandidates.length <= 1) {
    return matches;
  }

  // Prefer static drafts (with fixed content) over fully dynamic drafts (no fixed content)
  // If multiple static drafts exist, use the first one encountered
  const preferredCandidate =
    draftCandidates.find((candidate) => candidate.hasFixedContent) ||
    draftCandidates[0];

  const selectedMatch = preferredCandidate.match;
  const selectedDraftRuleId = selectedMatch.rule.id;
  const selectedDraftAction = preferredCandidate.action;

  logger.info("Limiting draft actions to a single rule selection", {
    module: MODULE,
    selectedDraftRuleId,
  });

  const copiedMessagingActions = collectMessagingChannelsFromOtherRules({
    matches,
    selectedMatch,
    selectedDraftAction,
  });

  return matches.map((match) => {
    if (match.rule.id === selectedDraftRuleId) {
      if (!copiedMessagingActions.length) {
        return match;
      }

      return {
        ...match,
        rule: {
          ...match.rule,
          actions: [...match.rule.actions, ...copiedMessagingActions],
        },
      };
    }

    const hasExtraDrafts = match.rule.actions.some((action) =>
      isDraftReplyActionType(action.type),
    );

    if (!hasExtraDrafts) {
      return match;
    }

    return {
      ...match,
      rule: {
        ...match.rule,
        actions: match.rule.actions.filter(
          (action) => !isDraftReplyActionType(action.type),
        ),
      },
    };
  });
}

function collectMessagingChannelsFromOtherRules<
  T extends { rule: RuleWithActions },
>({
  matches,
  selectedMatch,
  selectedDraftAction,
}: {
  matches: T[];
  selectedMatch: T;
  selectedDraftAction: RuleWithActions["actions"][number];
}) {
  const seenChannelIds = new Set(
    selectedMatch.rule.actions
      .filter((action) => isMessagingDraftActionType(action.type))
      .map((action) => action.messagingChannelId?.trim())
      .filter((channelId): channelId is string => Boolean(channelId)),
  );

  const actions: RuleWithActions["actions"] = [];

  for (const match of matches) {
    if (match === selectedMatch) continue;

    for (const action of match.rule.actions) {
      if (!isMessagingDraftActionType(action.type)) continue;

      const messagingChannelId = action.messagingChannelId?.trim();
      if (!messagingChannelId || seenChannelIds.has(messagingChannelId)) {
        continue;
      }

      seenChannelIds.add(messagingChannelId);
      actions.push({
        ...action,
        subject: selectedDraftAction.subject,
        content: selectedDraftAction.content,
        to: selectedDraftAction.to,
        cc: selectedDraftAction.cc,
        bcc: selectedDraftAction.bcc,
        delayInMinutes: selectedDraftAction.delayInMinutes,
        staticAttachments: selectedDraftAction.staticAttachments,
      });
    }
  }

  return actions;
}

function removeDraftReplyActionsFromMatches<
  T extends { rule: RuleWithActions },
>(matches: T[]): T[] {
  return matches.map((match) => ({
    ...match,
    rule: {
      ...match.rule,
      actions: match.rule.actions.filter(
        (action) => !isDraftReplyActionType(action.type),
      ),
    },
  }));
}
