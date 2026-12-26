"use client";
import { listensForSync } from "@/utils/automation/trigger-logic";
import { withLabelChoices } from "@/utils/automation/rule-labels";
import { TriggerName, ActionName } from "@/components/RuleHelp";
import { useEffect } from "react";
import { MailRuleSettings } from "@/app/(app)/settings/ColdEmailSettings";
import { requestPromptReview } from "@/utils/automation/prompt-review";
import {
  TriangleAlert,
  LoaderCircle,
  ArrowDown,
  ArrowUp,
  Copy,
  History,
  MoreHorizontal,
  Pen,
  Plus,
  Trash2,
  Keyboard,
  TextCursorInput,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { TableCell } from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuContent,
} from "@/components/ui/dropdown-menu";
import { defaultTaskWorkflows } from "@/utils/automation/task-workflows";
import { timersIn } from "@/utils/automation/timers";
import {
  commandDefaults,
  triggerDomain,
  type Domain,
} from "@/utils/automation/workspace";
import { boundTrigger, hotkeyTrigger } from "@/utils/automation/activation";
import {
  triggerSummary,
  resetApprovals,
  promptSummary,
  defaultEditorRule,
  type EditorRule,
} from "@/utils/automation/rule-editor";
import { copySample } from "@/utils/automation/library/sample";
import {
  RulePromptCell,
  RulesTable,
  RulesTableRow,
} from "../assistant/RulesTable";
import { Rules } from "../assistant/Rules";
import { AddRuleDialog } from "../assistant/AddRuleDialog";
import { BulkRunRules } from "../assistant/BulkRunRules";
import { RuleLibrary, useSampleRules } from "./RuleLibrary";
import { WorkflowEditor } from "./WorkflowEditor";
import type { useRuleBook } from "./useRuleBook";

type Book = ReturnType<typeof useRuleBook>;
type Props = { domain: Domain; book: Book; onHistory?: (name: string) => void };
export function RuleList({ domain, book, onHistory }: Props) {
  const { rules: all, busy, draft, edit } = book;

  useEffect(() => {
    for (const rule of all)
      if (rule.promptReview)
        requestPromptReview(domain, rule.promptReview.token);
  }, [all, domain]);
  const rows = all.map((rule) => (
    <RuleRow key={rule.id} rule={rule} book={book} onHistory={onHistory} />
  ));
  const presets =
    domain === "messages"
      ? commandDefaults
      : domain === "tasks"
        ? defaultTaskWorkflows(all)
        : [];
  const missing = presets.filter((p) => !all.some((r) => r.id === p.id));
  const empty = !all.length && domain !== "mail";
  const { data: samples } = useSampleRules(domain, empty);
  const mailbox = domain === "mail";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {book.paused && (
          <span className="mr-auto text-xs text-muted-foreground">
            Sync automations paused
          </span>
        )}
        {book.config?.enabled === false && (
          <span className="mr-auto text-xs text-muted-foreground">
            Event automations paused
          </span>
        )}
        {mailbox && <BulkRunRules />}
        <div className="flex max-w-full flex-wrap items-center justify-end gap-2 max-sm:gap-1.5 max-sm:[&>button]:px-2 max-sm:[&>button]:text-xs max-[360px]:[&>button>svg]:hidden">
          <AddRuleDialog
            domain={domain}
            onDraft={edit}
            disabled={busy}
            useWorkspace
          />
          <RuleLibrary
            key={domain}
            domain={domain}
            busy={busy}
            mailboxId={book.mailboxId}
            missing={missing}
            edit={edit}
          />
          <Button
            size="sm"
            variant="primaryPill"
            Icon={Plus}
            onClick={() => edit(defaultEditorRule(domain, book.mailboxId))}
            disabled={busy}
          >
            Add Automation
          </Button>
        </div>
      </div>
      {!draft && book.failure && (
        <p role="alert" className="text-sm text-destructive dark:text-rose-400">
          {book.failure}
        </p>
      )}
      {book.success && (
        <p role="status" className="text-sm">
          {book.success}
        </p>
      )}
      {book.issue && (
        <p role="status" className="text-sm text-muted-foreground">
          {book.issue}
        </p>
      )}
      {mailbox ? (
        <Rules showAddRuleButton={false} migrated={book.config?.mailOrigins}>
          {rows}
        </Rules>
      ) : (
        <Card className="overflow-hidden">
          <RulesTable>
            {rows}
            {empty &&
              samples
                ?.slice(0, 3)
                .map((example) => (
                  <RuleRow
                    key={example.name}
                    book={book}
                    rule={copySample(example)}
                    example
                  />
                ))}
          </RulesTable>
        </Card>
      )}
      {mailbox && book.emailAccountId && (
        <MailRuleSettings
          key={book.emailAccountId}
          emailAccountId={book.emailAccountId}
        />
      )}
      {draft && (
        <WorkflowEditor
          initial={draft.rule}
          busy={busy}
          error={book.failure}
          save={(rule, colors, onlyColors) =>
            book.change(rule, onlyColors ? "colors" : "save", colors)
          }
          close={book.close}
          editing={all.some((r) => r.id === draft.rule.id)}
          rules={all}
          mailboxTimers={book.config?.mailboxTimers}
          mailboxId={book.mailboxId}
          preset={presets.find((p) => p.id === draft.rule.id)}
        />
      )}
    </div>
  );
}
function RuleRow({
  book,
  rule: saved,
  example,
  onHistory,
}: Pick<Props, "book" | "onHistory"> & {
  rule: EditorRule;
  example?: boolean;
}) {
  const rule = withLabelChoices(saved);
  const { busy, change, edit } = book;
  const group = book.rules;
  const index = group.findIndex((r) => r.id === rule.id);
  const trigger = triggerSummary(rule, [
    ...timersIn(rule.setup ? [rule.setup] : book.rules),
    ...(book.config?.mailboxTimers ?? []),
  ]);
  const prompt = promptSummary(rule);

  const Icon = hotkeyTrigger(rule.trigger) ? Keyboard : TextCursorInput;
  const duplicate = () =>
    edit({
      ...rule,
      promptReview: undefined,
      actions: resetApprovals(rule.actions).map((a) =>
        a.timer
          ? {
              ...a,
              timer: {
                ...a.timer,
                id: crypto.randomUUID(),
                name: `${a.timer.name.slice(0, 90)} (copy)`,
              },
            }
          : a,
      ),
      id: crypto.randomUUID(),
      name: `${rule.name.slice(0, 90)} (copy)`,
      command: boundTrigger(rule.trigger) ? "" : undefined,
    });
  return (
    <RulesTableRow
      enabled={example || rule.enabled || !!rule.promptReview}
      onClick={() => edit(rule)}
    >
      <TableCell
        className="w-12 px-2 py-3 text-center sm:w-16 sm:px-4"
        onClick={(event) => event.stopPropagation()}
      >
        {example ? (
          <Button
            size="iconSm"
            variant="ghost"
            aria-label={`Use ${rule.name}`}
            onClick={() => edit(rule)}
          >
            <Plus className="size-4" />
          </Button>
        ) : (
          <Switch
            size="sm"
            checked={rule.enabled}
            aria-label={`Enable ${rule.name}`}
            disabled={busy || !!rule.promptReview}
            onCheckedChange={(enabled) => change({ ...rule, enabled })}
          />
        )}
      </TableCell>
      <TableCell className="max-w-36 whitespace-normal break-words px-2 py-3 font-medium sm:max-w-64 sm:px-4">
        <button type="button" className="text-left [overflow-wrap:anywhere]">
          {rule.name}
        </button>
        {rule.promptReview && (
          <button
            type="button"
            className="ml-1.5 inline-grid size-6 place-items-center align-middle text-attention"
            title={
              rule.promptReview.state === "pending"
                ? "Checking prompt · Automation off"
                : "Review prompt · Automation off"
            }
            aria-label={`Review prompt for ${rule.name}`}
            onClick={(event) => {
              event.stopPropagation();
              if (rule.promptReview)
                requestPromptReview(
                  triggerDomain(rule.trigger),
                  rule.promptReview.token,
                  true,
                );
            }}
          >
            {rule.promptReview.state === "pending" ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <TriangleAlert className="size-4" />
            )}
          </button>
        )}
        {example && (
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            Example
          </span>
        )}
      </TableCell>
      <TableCell className="max-w-28 whitespace-normal break-words px-2 py-3 text-sm sm:max-w-48 sm:px-4">
        <TriggerName trigger={rule.trigger} rule={rule} label={trigger}>
          {boundTrigger(rule.trigger) ? (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-muted px-2 py-1">
              <Icon className="hidden size-3.5 shrink-0 text-muted-foreground sm:block" />
              <code className="truncate text-xs">{trigger}</code>
            </span>
          ) : (
            <span className="min-w-0 line-clamp-2">{trigger}</span>
          )}
        </TriggerName>
      </TableCell>
      <RulePromptCell text={prompt} />
      <TableCell className="max-w-40 px-2 py-3 sm:max-w-72 sm:px-4">
        <div className="flex flex-wrap gap-1 text-xs [&>span]:rounded-md [&>span]:bg-muted [&>span]:px-2 [&>span]:py-1 [&>span]:whitespace-normal [&>span]:[overflow-wrap:anywhere]">
          {rule.actions.map((a, i) => (
            <ActionName
              key={i}
              action={a}
              rule={rule}
              source={triggerDomain(rule.trigger)}
            />
          ))}
        </div>
      </TableCell>
      <TableCell
        className="w-fit whitespace-nowrap px-1 py-2 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        {!example && (
          <>
            {rule.trigger === "agents.run" && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !rule.enabled}
                onClick={() => book.run(rule)}
              >
                Run
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busy}
                  aria-label={`Options for ${rule.name}`}
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => edit(rule)}>
                  <Pen className="mr-2 size-4" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem onClick={duplicate}>
                  <Copy className="mr-2 size-4" />
                  Duplicate
                </DropdownMenuItem>
                {listensForSync(rule) && onHistory && (
                  <DropdownMenuItem onClick={() => onHistory(rule.name)}>
                    <History className="mr-2 size-4" />
                    History
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  disabled={index <= 0}
                  onClick={() => change(rule, "up")}
                >
                  <ArrowUp className="mr-2 size-4" />
                  Move up
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={index >= group.length - 1}
                  onClick={() => change(rule, "down")}
                >
                  <ArrowDown className="mr-2 size-4" />
                  Move down
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    if (confirm(`Delete “${rule.name}”?`))
                      change(rule, "remove");
                  }}
                >
                  <Trash2 className="mr-2 size-4" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </TableCell>
    </RulesTableRow>
  );
}
