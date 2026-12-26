import "server-only";
import { ConditionType } from "@/utils/config";
import type { MatchReason } from "@/utils/ai/choose-rule/types";
import {
  getPreviouslyExecutedRuleIds,
  LearnedPatternsLoader,
  matchesGroupRule,
} from "@/utils/ai/choose-rule/match-rules";
import { getClassificationFeedback } from "@/utils/rule/classification-feedback";
import { getEmailForLLM } from "@/utils/get-email-from-message";
import { isCalendarInvite } from "@/utils/parse/calender-event";
import { previousEmails, emailPreviews } from "./mail-context";
import type { RuleWithActions } from "@/utils/types";
import type { Logger } from "@/utils/logger";
import type { PreparedEvent } from "./background";
import {
  eligibleEvents,
  planDelivery,
  retainSteps,
  type Observed,
} from "./events";
import type { PendingDelivery } from "./mail-delivery";
import { executeAction, type Invocation } from "./execute";
import type { WorkflowConfig } from "./workspace-store";
import { mailboxWorkflow, mailboxCandidates } from "./mail-workflows";
import {
  hasNewerMail,
  knownLabelIds,
  mailLabelGroups,
} from "./mail-label-groups";
import { replyLabelsFromRules } from "@/utils/reply-tracker/label-mapping";
import type { MailDelivery } from "./mail-execution";
import { isMailOperation } from "./action-catalog";
import { mailLabelReader } from "./mail-labels";
import { mailEvent } from "./mail-event";
import type { Workflow } from "./workspace";

type Input = {
  delivery: MailDelivery;
  pending?: PendingDelivery;
  book: WorkflowConfig;
  records: RuleWithActions[];
  history?: MailDelivery["message"][];
  preview: boolean;
  learning: boolean;
  skipDraftReplies?: boolean;
  skipArchive?: boolean;
  logger: Logger;
};

// Learnings are evidence for one condition. A replacement prompt should never
// be overridden by sender history from an unrelated earlier definition.
export function sameSenderCondition(rule: Workflow, origin: RuleWithActions) {
  return rule.prompt === mailboxWorkflow(origin)?.prompt;
}

// The connector supplies thread history and saved sender feedback as evidence.
// Eligibility, prompt handling, match policy, action order and idempotency all
// use the same plan and executor as an event from any other tab.
export async function planInboxDelivery(input: Input) {
  const prepared = await prepareInboxDelivery(input);
  if (!prepared) return { steps: [] };
  const { pending, book } = input;
  if (pending) {
    // Rebuild in the original order without asking the classifier for new
    // winners. Still validate the current rules, activation and source filters.
    const current = new Map(book.rules.map((r) => [r.id, r]));
    const rules = pending.rules.flatMap(([id, since]) => {
      const rule = current.get(id);
      return rule && book.since[id] === since ? [rule] : [];
    });
    const keys = new Set(pending.keys);
    return {
      steps: prepared.bind(
        eligibleEvents({ ...book, rules }, [prepared.event], Date.now(), {
          resume: (step) => keys.has(step.key),
        }),
      ),
    };
  }
  const plan = await planDelivery(
    input.delivery.account.userId,
    input.book,
    [prepared.event],
    input.delivery.timestamp.getTime(),
    input.preview,
  );
  const steps = prepared.bind(plan.actions);
  const incomplete = plan.unresolved.get(prepared.event);
  if (incomplete) {
    const { error } = incomplete;
    if (input.preview) throw error;
    // The provider delivery must retain its order and original draft owner.
    // Only unrelated actions are ready until all competing matches are known.
    return {
      steps: steps.filter((step) => !step.sequence),
      failure: { error },
    };
  }
  return { steps };
}

export async function prepareInboxDelivery(input: Input, observed?: Observed) {
  const { book, records, preview, learning, logger, delivery } = input;
  const { account, provider, message, direction } = delivery;
  const now = delivery.timestamp.getTime();
  const event = mailEvent(message, account.email);
  const receivedAt = event.time;
  const candidates = mailboxCandidates(book, account.id, direction).filter(
    (r) => preview || (book.since[r.id] ?? now) <= (receivedAt ?? 0),
  );
  if (!book.enabled || !candidates.length) return null;
  const reply = provider.isReplyInThread(message);
  const linked = new Map(
    records
      .filter((row) => book.mailOrigins?.[row.id] === account.id)
      .map((row) => [row.id, row]),
  );
  const accountRules = records.filter((r) => r.emailAccountId === account.id);
  const replyLabels = replyLabelsFromRules(accountRules);
  const labelIds = knownLabelIds(accountRules);
  // All actions in a delivery share one view of cross-tab membership.
  // Drafts, previews and unrelated actions never have to read other books.
  let membership: ReturnType<typeof mailLabelGroups> | undefined;
  const groupsForDelivery = () =>
    (membership ??= mailLabelGroups(account.userId, account.id, book));
  const sender = direction === "Incoming" ? event.email : undefined;
  const [continuing, groups, feedback, history, labels] = await Promise.all([
    reply && !preview
      ? getPreviouslyExecutedRuleIds({
          emailAccountId: account.id,
          threadId: message.threadId,
        })
      : [],
    sender && candidates.some((r) => linked.get(r.id)?.groupId)
      ? new LearnedPatternsLoader(learning).getGroups(account.id)
      : null,
    sender
      ? getClassificationFeedback({
          emailAccountId: account.id,
          senderEmail: sender,
          provider,
          logger,
        })
      : null,
    input.history ??
      (reply && !preview ? provider.getThreadMessages(message.threadId) : []),
    observed?.item.labels ??
      mailLabelReader(provider, book.rules, account.id)(message),
  ]);
  const superseded = hasNewerMail(message, history ?? []);
  const matched = new Map<string, MatchReason[]>();
  const rules = candidates.filter((rule) => {
    const origin = linked.get(rule.id);
    if (
      !groups ||
      !origin?.groupId ||
      !rule.matchPolicy ||
      !sameSenderCondition(rule, origin)
    )
      return true;
    const signal = matchesGroupRule(origin, groups, message);
    if (signal.ruleExcluded) return false;
    if (signal.matchingItem && signal.group)
      matched.set(rule.id, [
        {
          type: ConditionType.LEARNED_PATTERN,
          group: signal.group,
          groupItem: signal.matchingItem,
        },
      ]);
    return true;
  });
  const previous = emailPreviews(
    previousEmails(history ?? [], account.email, event),
  );
  const current = getEmailForLLM(message, {
    maxLength: 3000,
    extractReply: reply,
    stripSignature: true,
  });
  const context = {
    mailbox: account.email,
    isCalendarInvite: isCalendarInvite(message),
    mailingList: !!current.listUnsubscribe,
    current: {
      from: current.from,
      to: current.to,
      subject: current.subject,
      content: current.content,
    },
    corrections: feedback,
    previousNewestFirst: previous,
  };
  const audience = Object.fromEntries(
    rules
      .filter(
        (rule) =>
          !observed?.audience ||
          (Object.hasOwn(observed.audience, rule.id) &&
            observed.audience[rule.id] === book.since[rule.id]),
      )
      .map((r) => [r.id, book.since[r.id] ?? 0]),
  );
  const source: Observed = {
    trigger: "mail.inbox",
    audience,
    item: {
      ...event,
      ...(labels && { labels }),
      mailboxId: account.id,
      time: observed?.item.time ?? now,
      direction,
      mailStage: "Live",
      text: message.textPlain?.slice(0, 8000) || current.content || event.text,
      thread: reply ? "Other reply" : "New or continuing",
      continuingRules: [...continuing],
    },
    evidence: { context, matched: [...matched.keys()] },
  };
  return {
    event: source,
    bind(steps: Invocation[]) {
      const drafts = steps.filter(
        (s) => s.action.kind === "mail.draftReply" && !s.action.target,
      );
      // One reply per incoming email. A supplied body wins over automatic drafting.
      const draft = drafts.find((s) => !s.action.threadDraft) ?? drafts[0];
      const kept = retainSteps(steps, (step) => {
        if (drafts.includes(step) && (input.skipDraftReplies || step !== draft))
          return false;
        return !(input.skipArchive && step.action.kind === "mail.archive");
      });
      return kept.map((step) => {
        const origin = linked.get(step.ruleId!);
        const reasons: MatchReason[] = matched.get(step.ruleId!) ?? [
          {
            type: rules.find((r) => r.id === step.ruleId)?.prompt
              ? ConditionType.AI
              : ConditionType.STATIC,
          },
        ];
        return {
          ...step,
          // Keep provider writes on this message in order across retries.
          sequence:
            !step.action.target && isMailOperation(step.action.kind)
              ? message
              : undefined,
          delivery: {
            ...delivery,
            origin,
            reasons,
            replyLabels,
            labelIds,
            groupsForDelivery,
            superseded,
            retry: !!input.pending,
          },
        };
      });
    },
  } satisfies PreparedEvent;
}

export async function runInboxStep(
  step: Invocation,
  book: WorkflowConfig,
  logger: Logger,
) {
  const userId = step.delivery!.account.userId;
  return executeAction(userId, { ...step, background: {} }, logger, book);
}
