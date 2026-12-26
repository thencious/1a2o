"use client";

import { ScrollPreload } from "@inboxzero/mail-ui/ScrollPreload";
import { Fragment, useMemo, useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { useQueryState, parseAsString } from "nuqs";
import { format, isToday, isYesterday } from "date-fns";
import { LoadingContent } from "@/components/LoadingContent";
import type { GetExecutedRulesResponse } from "@/app/api/user/executed-rules/history/route";
import { AlertBasic } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/Badge";
import { RulesSelect } from "@/app/(app)/[emailAccountId]/assistant/RulesSelect";
import { useAccount } from "@/providers/EmailAccountProvider";
import { useChatCommands } from "@/providers/ChatProvider";
import { useExecutedRules } from "@/hooks/useExecutedRules";
import { useMessagesBatch } from "@/hooks/useMessagesBatch";
import type { ParsedMessage } from "@/utils/types";
import { EmailMessageCell } from "@/components/EmailMessageCell";
import { FixWithChat } from "@/app/(app)/[emailAccountId]/assistant/FixWithChat";
import { ResultsDisplay } from "@/app/(app)/[emailAccountId]/assistant/ResultDisplay";

type ExecutedRuleResult = GetExecutedRulesResponse["results"][number];

export function History() {
  const [ruleId] = useQueryState("ruleId", parseAsString.withDefault("all"));
  return (
    <>
      <RulesSelect />
      <Card className="mt-2">
        <HistoryPages key={ruleId} ruleId={ruleId} />
      </Card>
    </>
  );
}

function HistoryPages({
  ruleId,
  threadId,
  latestMessageId,
}: {
  ruleId: string;
  threadId?: string;
  latestMessageId?: string;
}) {
  const { data, isLoading, error, preload } = useExecutedRules({
    ruleId,
    threadId,
    excludeMessageId: latestMessageId,
  });
  const seen = new Set<string>();
  return (
    <LoadingContent loading={isLoading} error={data ? undefined : error}>
      {!threadId && !data?.[0]?.results.length && !preload.next && (
        <AlertBasic
          title="No history"
          description={
            ruleId === "all"
              ? "No emails have been processed yet."
              : "No emails have been processed for this automation."
          }
        />
      )}
      {data?.map(({ results }) => {
        const rows = results.filter((row) => {
          const id = threadId ? row.messageId : row.threadId;
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        if (!rows.length) return null;
        return (
          <HistoryPage
            key={rows[0].messageId}
            data={rows}
            ruleId={ruleId}
            nested={!!threadId}
          />
        );
      })}
      <ScrollPreload {...preload} />
    </LoadingContent>
  );
}

// Fetch bodies for each page independently. A long history must not grow
// a single URL containing every message ID or refetch the previous pages.
function HistoryPage({
  data,
  ruleId,
  nested,
}: {
  data: ExecutedRuleResult[];
  ruleId: string;
  nested: boolean;
}) {
  const ids = data.map((row) => row.messageId);
  const {
    data: batch,
    isLoading: messagesLoading,
    error,
  } = useMessagesBatch({ ids });
  const messagesById = mapMessagesById(batch?.messages ?? []);
  if (!nested)
    return (
      <HistoryTable {...{ data, ruleId, messagesById, messagesLoading }} />
    );
  return (
    <LoadingContent loading={false} error={error}>
      <Table className="max-sm:block">
        <TableBody className="max-sm:block">
          {data.map((result) => (
            <HistoryMessageRow
              key={result.messageId}
              result={result}
              message={messagesById[result.messageId]}
              messagesLoading={messagesLoading}
            />
          ))}
        </TableBody>
      </Table>
    </LoadingContent>
  );
}

function HistoryTable({
  data,
  ruleId,
  messagesById,
  messagesLoading,
}: {
  data: GetExecutedRulesResponse["results"];
  ruleId: string;
  messagesById: Record<string, ParsedMessage>;
  messagesLoading: boolean;
}) {
  const groups = useMemo(() => groupByDate(data), [data]);

  return (
    <div>
      <Table className="max-sm:block">
        <TableBody className="max-sm:block">
          {groups.map((group) => (
            <Fragment key={group.key}>
              <TableRow className="hover:bg-transparent max-sm:block">
                <TableCell
                  colSpan={2}
                  className="max-sm:block bg-muted/40 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  {formatDateGroupLabel(group.date)}
                </TableCell>
              </TableRow>
              {group.items.map((er) => (
                <HistoryThread
                  key={er.threadId}
                  result={er}
                  ruleId={ruleId}
                  message={messagesById[er.messageId]}
                  messagesLoading={messagesLoading}
                />
              ))}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function HistoryThread({
  result,
  ruleId,
  message,
  messagesLoading,
}: {
  result: ExecutedRuleResult;
  ruleId: string;
  message?: ParsedMessage;
  messagesLoading: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <HistoryMessageRow
        result={result}
        message={message}
        messagesLoading={messagesLoading}
        leading={
          result.messageCount > 1 ? (
            <Button
              variant="ghost"
              size="iconSm"
              aria-label={
                expanded ? "Collapse conversation" : "Expand conversation"
              }
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              <ChevronRightIcon
                className={expanded ? "size-4 rotate-90" : "size-4"}
              />
            </Button>
          ) : undefined
        }
        messageCount={result.messageCount}
      />
      {expanded && (
        <TableRow className="bg-muted/30 hover:bg-muted/30 max-sm:block">
          <TableCell colSpan={2} className="pl-10 max-sm:block max-sm:pl-4">
            <HistoryPages
              threadId={result.threadId}
              latestMessageId={result.messageId}
              ruleId={ruleId}
            />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function HistoryMessageRow({
  result,
  message,
  messagesLoading,
  leading,
  messageCount,
}: {
  result: ExecutedRuleResult;
  message?: ParsedMessage;
  messagesLoading: boolean;
  leading?: React.ReactNode;
  messageCount?: number;
}) {
  const { userEmail } = useAccount();
  const { setInput } = useChatCommands();
  const isMessageLoading = !message && messagesLoading;
  return (
    <TableRow className="max-sm:flex max-sm:flex-col">
      <TableCell className="max-sm:pb-2">
        <div className="flex items-start gap-2">
          {leading}
          <div className="min-w-0 flex-1">
            <EmailCell
              message={message}
              messageId={result.messageId}
              threadId={result.threadId}
              userEmail={userEmail}
              isMessageLoading={isMessageLoading}
            />
            {messageCount === undefined &&
              result.executedRules[0]?.createdAt && (
                <div className="mt-1 text-xs text-muted-foreground">
                  {format(
                    new Date(result.executedRules[0].createdAt),
                    "MMM d, yyyy, p",
                  )}
                </div>
              )}
            <div className="mt-2 flex flex-wrap gap-2">
              {messageCount && messageCount > 1 ? (
                <Badge color="blue">{messageCount} messages handled</Badge>
              ) : null}
              {!result.executedRules[0]?.automated && (
                <Badge color="yellow">Applied manually</Badge>
              )}
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell className="max-sm:pt-0">
        <RuleCell
          executedRules={result.executedRules}
          message={message}
          setInput={setInput}
          isMessageLoading={isMessageLoading}
        />
      </TableCell>
    </TableRow>
  );
}

function EmailCell({
  message,
  threadId,
  messageId,
  userEmail,
  isMessageLoading,
}: {
  message?: ParsedMessage;
  threadId: string;
  messageId: string;
  userEmail: string;
  isMessageLoading: boolean;
}) {
  if (message) {
    return (
      <EmailMessageCell
        sender={message.headers.from}
        subject={message.headers.subject}
        snippet={message.snippet}
        userEmail={userEmail}
        threadId={threadId}
        messageId={messageId}
        labelIds={message.labelIds}
      />
    );
  }

  if (isMessageLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-4 w-72" />
        <Skeleton className="h-4 w-80" />
      </div>
    );
  }

  return (
    <span className="text-sm text-muted-foreground">Email unavailable</span>
  );
}

function RuleCell({
  executedRules,
  message,
  setInput,
  isMessageLoading,
}: {
  executedRules: GetExecutedRulesResponse["results"][number]["executedRules"];
  message?: ParsedMessage;
  setInput: (input: string) => void;
  isMessageLoading: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:justify-end">
      <div className="min-w-0">
        <ResultsDisplay results={executedRules} />
      </div>
      {message ? (
        <FixWithChat
          setInput={setInput}
          message={message}
          results={executedRules}
        />
      ) : isMessageLoading ? (
        <Skeleton className="h-9 w-16" />
      ) : (
        <Button variant="outline" size="sm" disabled>
          Fix
        </Button>
      )}
    </div>
  );
}

function mapMessagesById(messages: ParsedMessage[]) {
  return messages.reduce<Record<string, ParsedMessage>>((acc, message) => {
    acc[message.id] = message;
    return acc;
  }, {});
}

function groupByDate(items: ExecutedRuleResult[]) {
  const groups: {
    key: string;
    date: Date | null;
    items: ExecutedRuleResult[];
  }[] = [];
  for (const item of items) {
    const createdAt = item.executedRules[0]?.createdAt;
    const date = createdAt ? new Date(createdAt) : null;
    const key = date ? format(date, "yyyy-MM-dd") : "unknown";
    const last = groups[groups.length - 1];
    if (last?.key === key) {
      last.items.push(item);
    } else {
      groups.push({ key, date, items: [item] });
    }
  }
  return groups;
}

function formatDateGroupLabel(date: Date | null) {
  if (!date) return "Unknown date";
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  if (date.getFullYear() === new Date().getFullYear()) {
    return format(date, "EEEE, MMM d");
  }
  return format(date, "EEEE, MMM d, yyyy");
}
