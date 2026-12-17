"use client";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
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
import { commandDefaults, type Domain } from "@/utils/automation/workspace";
import { boundTrigger, hotkeyTrigger } from "@/utils/automation/activation";
import {
  triggerSummary,
  actionSummary,
  resetApprovals,
  promptSummary,
  taskActionText,
  defaultEditorRule,
  type EditorRule,
} from "@/utils/automation/rule-editor";
import { examples, blankWorkflow } from "@/utils/automation/examples";
import { RulesTable, RulesTableRow } from "../assistant/RulesTable";
import { Rules } from "../assistant/Rules";
import { AddRuleDialog } from "../assistant/AddRuleDialog";
import { BulkRunRules } from "../assistant/BulkRunRules";
import { WorkflowEditor } from "./WorkflowEditor";
import type { useRuleBook } from "./useRuleBook";

type Book = ReturnType<typeof useRuleBook>;
type Props = { domain: Domain; book: Book; onHistory?: (name: string) => void };
export function RuleList({ domain, book, onHistory }: Props) {
  const { rules, native, busy, draft, edit } = book;
  const all: EditorRule[] = [...native, ...rules];
  const rows = all.map((rule) => (
    <RuleRow
      key={String(!!rule.policy || !!rule.classifier) + rule.id}
      rule={rule}
      book={book}
      onHistory={onHistory}
    />
  ));
  const empty = !all.length && domain !== "mail";
  const mailbox = domain === "mail";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {book.paused && (
          <span className="mr-auto text-xs text-muted-foreground">
            Label rules paused
          </span>
        )}
        {book.config?.enabled === false && (
          <span className="mr-auto text-xs text-muted-foreground">
            Event rules paused
          </span>
        )}
        {mailbox && (
          <>
            <BulkRunRules />
            <AddRuleDialog />
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline">
              Examples
              <ChevronDown className="ml-1 size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {examples[domain].map((example) => (
              <DropdownMenuItem
                key={example.name}
                onClick={() => edit(blankWorkflow(domain, example))}
              >
                {example.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          size="sm"
          Icon={Plus}
          onClick={() => edit(defaultEditorRule(domain), mailbox)}
          disabled={busy}
        >
          Add Rule
        </Button>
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
        <Rules showAddRuleButton={false}>{rows}</Rules>
      ) : (
        <Card className="overflow-hidden">
          <RulesTable>
            {rows}
            {empty &&
              examples[domain].map((example) => (
                <RuleRow
                  key={example.name}
                  book={book}
                  rule={blankWorkflow(domain, example)}
                  example
                />
              ))}
          </RulesTable>
        </Card>
      )}
      {draft && (
        <WorkflowEditor
          initial={draft.rule}
          busy={busy}
          error={book.failure}
          save={book.change}
          close={book.close}
          editing={book.group(draft.rule).some((r) => r.id === draft.rule.id)}
          rules={rules}
          mail={draft.mail}
        />
      )}
    </div>
  );
}
function RuleRow({
  book,
  rule,
  example,
  onHistory,
}: Pick<Props, "book" | "onHistory"> & {
  rule: EditorRule;
  example?: boolean;
}) {
  const { busy, change, edit } = book;
  const group = book.group(rule);
  const index = group.findIndex((r) => r.id === rule.id);
  const trigger = triggerSummary(rule);
  const prompt = promptSummary(rule);
  const native = !!rule.policy || !!rule.classifier;
  const fixed = commandDefaults.some((x) => x.id === rule.id);
  const Icon = hotkeyTrigger(rule.trigger) ? Keyboard : TextCursorInput;
  const duplicate = () =>
    edit({
      ...rule,
      nativeIndex: undefined,
      actions: resetApprovals(rule.actions),
      id: crypto.randomUUID(),
      name: `${rule.name.slice(0, 90)} (copy)`,
      command: boundTrigger(rule.trigger) ? "" : undefined,
    });
  return (
    <RulesTableRow enabled={example || rule.enabled} onClick={() => edit(rule)}>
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
            disabled={busy}
            onCheckedChange={(enabled) => change({ ...rule, enabled })}
          />
        )}
      </TableCell>
      <TableCell className="max-w-36 whitespace-normal break-words px-2 py-3 font-medium sm:max-w-64 sm:px-4">
        <button type="button" className="text-left [overflow-wrap:anywhere]">
          {rule.name}
        </button>
        {example && (
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            Example
          </span>
        )}
      </TableCell>
      <TableCell
        className="max-w-28 whitespace-normal break-words px-2 py-3 text-sm sm:max-w-48 sm:px-4"
        title={trigger}
      >
        {boundTrigger(rule.trigger) ? (
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-muted px-2 py-1">
            <Icon className="hidden size-3.5 shrink-0 text-muted-foreground sm:block" />
            <code className="truncate text-xs">{trigger}</code>
          </span>
        ) : (
          <span className="line-clamp-2">{trigger}</span>
        )}
      </TableCell>
      <TableCell
        className="hidden max-w-64 px-2 py-3 text-sm text-muted-foreground md:table-cell sm:px-4"
        title={prompt}
      >
        <span className="line-clamp-2 whitespace-normal [overflow-wrap:anywhere]">
          {prompt || "—"}
        </span>
      </TableCell>
      <TableCell className="max-w-40 px-2 py-3 sm:max-w-72 sm:px-4">
        <div className="flex flex-wrap gap-1 text-xs [&>span]:rounded-md [&>span]:bg-muted [&>span]:px-2 [&>span]:py-1 [&>span]:whitespace-normal [&>span]:[overflow-wrap:anywhere]">
          {rule.policy && <span>{taskActionText(rule.policy)}</span>}
          {rule.label && <span>Label as {rule.label}</span>}
          {rule.actions.map((a, i) => (
            <span key={i}>{actionSummary(a)}</span>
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
                {(!rule.policy || rule.policy.action === "instruction") && (
                  <DropdownMenuItem onClick={duplicate}>
                    <Copy className="mr-2 size-4" />
                    Duplicate
                  </DropdownMenuItem>
                )}
                {rule.classifier && onHistory && (
                  <DropdownMenuItem onClick={() => onHistory(rule.name)}>
                    <History className="mr-2 size-4" />
                    History
                  </DropdownMenuItem>
                )}
                {native && (
                  <>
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
                  </>
                )}
                {!fixed && (
                  <DropdownMenuItem
                    onClick={() => {
                      if (confirm(`Delete “${rule.name}”?`))
                        change(rule, "remove");
                    }}
                  >
                    <Trash2 className="mr-2 size-4" />
                    Delete
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </TableCell>
    </RulesTableRow>
  );
}
