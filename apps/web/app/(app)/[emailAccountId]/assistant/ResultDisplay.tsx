import groupBy from "lodash/groupBy";
import sortBy from "lodash/sortBy";
import { capitalCase } from "capital-case";
import { getRuleResultReasonDisplay } from "@/utils/rule/reason-display";
import { HoverCard } from "@/components/HoverCard";
import { Badge } from "@/components/Badge";
import { conditionTypesToString } from "@/utils/condition";
import { ExecutedRuleStatus, LogicalOperator } from "@/generated/prisma/enums";
import type { Rule } from "@/generated/prisma/client";
import { Button } from "@/components/ui/button";
import { MessageText, MutedText } from "@/components/Typography";
import { EyeIcon } from "lucide-react";
import { useRuleDialog } from "@/app/(app)/[emailAccountId]/assistant/RuleDialog";
import { ThreadSkipHint } from "@/app/(app)/[emailAccountId]/assistant/ThreadSkipHint";
import { LearnedPatternExclusionHint } from "@/app/(app)/[emailAccountId]/assistant/LearnedPatternExclusionHint";
import type { RunRulesResult } from "@/utils/ai/choose-rule/run-rules";
import { RuleActions } from "@/components/RuleActions";
import { useAccount } from "@/providers/EmailAccountProvider";

export function ResultsDisplay({
  results,
  showFullContent = false,
}: {
  results: RunRulesResult[];
  showFullContent?: boolean;
}) {
  const groupedResults = groupBy(results, (result) =>
    result.createdAt.toString(),
  );

  const sortedBatches = sortBy(
    Object.entries(groupedResults),
    ([, batchResults]) => {
      const createdAt = batchResults[0]?.createdAt;
      return createdAt ? -new Date(createdAt) : 0; // Negative for descending order
    },
  );

  return (
    <div className="flex flex-col gap-2">
      {sortedBatches.map(([date, batchResults], batchIndex) => (
        <div key={date}>
          {batchIndex === 1 && sortedBatches.length > 1 && (
            <div className="my-1 text-xs text-muted-foreground">Previous:</div>
          )}
          <div
            className={
              showFullContent
                ? "flex flex-col gap-4"
                : "flex flex-wrap gap-1 sm:flex-nowrap"
            }
          >
            {batchResults.map((result, resultIndex) => (
              <ResultDisplay
                key={`${date}-${resultIndex}`}
                result={result}
                showFullContent={showFullContent}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ResultDisplay({
  result,
  showFullContent = false,
}: {
  result: RunRulesResult;
  showFullContent?: boolean;
}) {
  const { rule, status } = result;

  if (showFullContent) {
    return (
      <div className="w-full">
        <ResultDisplayContent result={result} />
      </div>
    );
  }

  return (
    <HoverCard
      content={<ResultDisplayContent result={result} />}
      className="w-max min-w-64 max-w-[min(32rem,calc(100vw-2rem))] overflow-visible"
    >
      <Badge
        color={rule ? "green" : "red"}
        className="whitespace-nowrap max-sm:whitespace-normal max-sm:break-all max-sm:max-w-full"
      >
        {rule
          ? rule.name
          : status === ExecutedRuleStatus.SKIPPED
            ? "No match found"
            : capitalCase(status)}
        <EyeIcon className="ml-1.5 size-3.5 shrink-0 opacity-70" />
      </Badge>
    </HoverCard>
  );
}

export function ResultDisplayContent({ result }: { result: RunRulesResult }) {
  const { rule, status, reason } = result;
  const reasonDisplay = getRuleResultReasonDisplay(reason ?? "");
  const skippedThreadRuleNames =
    result.selectionMetadata?.skippedThreadRuleNames ?? [];
  const learnedPatternExcludedRules =
    result.selectionMetadata?.learnedPatternExcludedRules ?? [];

  const { ruleDialog, RuleDialogComponent } = useRuleDialog();
  const { provider } = useAccount();

  return (
    <div>
      <div className="flex justify-between font-medium">
        {rule ? (
          <>
            {rule.name}
            <Badge color="blue">{conditionTypesToString(rule)}</Badge>
          </>
        ) : (
          status === ExecutedRuleStatus.SKIPPED && "No match found"
        )}
      </div>
      <div className="mt-2">
        {rule ? <PrettyConditions rule={rule} /> : null}
      </div>
      <div className="mt-2">
        {!!rule && (
          <Button
            size="sm"
            onClick={() => {
              ruleDialog.onOpen({ ruleId: rule.id });
            }}
          >
            View matching rule
          </Button>
        )}
      </div>

      <div className="mt-2">
        {result.actionItems?.length ? (
          <>
            <div className="font-medium text-sm mb-1">Actions:</div>
            <RuleActions
              actions={
                result.actionItems?.map((action) => ({
                  id: action.id,
                  type: action.type,
                  label: action.label,
                  folderName: action.folderName,
                  content: action.content,
                  to: action.to,
                  subject: action.subject,
                  cc: action.cc,
                  bcc: action.bcc,
                  url: action.url,
                })) || []
              }
              provider={provider}
              labels={[]}
            />
          </>
        ) : (
          <div className="text-muted-foreground text-sm">No actions taken</div>
        )}
      </div>

      {(status === ExecutedRuleStatus.SKIPPED ||
        learnedPatternExcludedRules.length > 0) && (
        <div className="mt-3 space-y-2">
          {status === ExecutedRuleStatus.SKIPPED && (
            <ThreadSkipHint skippedThreadRuleNames={skippedThreadRuleNames} />
          )}
          {learnedPatternExcludedRules.length > 0 && (
            <LearnedPatternExclusionHint
              learnedPatternExcludedRules={learnedPatternExcludedRules}
            />
          )}
        </div>
      )}

      {(!!reasonDisplay.reason ||
        reasonDisplay.actionFailureMessages.length > 0) && (
        <div className="mt-4 space-y-2 bg-muted p-2 rounded-md">
          <div className="font-medium text-sm">
            Reason for choosing this rule:
          </div>
          {!!reasonDisplay.reason && (
            <MessageText className="whitespace-pre-wrap break-words">
              {reasonDisplay.reason}
            </MessageText>
          )}
          {reasonDisplay.actionFailureMessages.length > 0 && (
            <div className="space-y-1">
              <div className="font-medium text-sm">Action issues:</div>
              <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700 dark:text-foreground">
                {reasonDisplay.actionFailureMessages.map((message) => (
                  <li key={message} className="break-words">
                    {message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <RuleDialogComponent />
    </div>
  );
}

function PrettyConditions({
  rule,
}: {
  rule: Pick<
    Rule,
    "from" | "to" | "subject" | "body" | "instructions" | "conditionalOperator"
  >;
}) {
  const conditions: { text: string; isInstructions?: boolean }[] = [];

  // Static conditions - grouped with commas
  const staticConditions: string[] = [];
  if (rule.from) staticConditions.push(`From: ${rule.from}`);
  if (rule.subject) staticConditions.push(`Subject: "${rule.subject}"`);
  if (rule.to) staticConditions.push(`To: ${rule.to}`);
  if (rule.body) staticConditions.push(`Body: "${rule.body}"`);
  if (staticConditions.length)
    conditions.push({ text: staticConditions.join(", ") });

  if (rule.instructions)
    conditions.push({ text: rule.instructions, isInstructions: true });

  const operator =
    rule.conditionalOperator === LogicalOperator.AND ? "AND" : "OR";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {conditions.map((condition, index) => (
        <div key={index} className="flex min-w-0 items-center gap-1.5">
          <MutedText
            className={
              condition.isInstructions
                ? "line-clamp-2 whitespace-pre-line break-words"
                : undefined
            }
          >
            {condition.text}
          </MutedText>
          {index < conditions.length - 1 && (
            <Badge color="purple" className="text-xs">
              {operator}
            </Badge>
          )}
        </div>
      ))}
    </div>
  );
}
