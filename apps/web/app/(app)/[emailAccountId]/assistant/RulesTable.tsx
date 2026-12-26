import { StepName } from "@/components/RuleHelp";
import type { ReactNode } from "react";
import { Tooltip } from "@/components/Tooltip";
import { MutedText } from "@/components/Typography";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function RulesToolbar({
  description,
  actions,
}: {
  description: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <MutedText className="hidden sm:block">{description}</MutedText>
      <div className="flex shrink-0 items-center gap-2">{actions}</div>
    </div>
  );
}

export function RulesTable({
  children,
  headerAction,
}: {
  children: ReactNode;
  headerAction?: ReactNode;
}) {
  return (
    <Table className="workspace-rules-table">
      <TableHeader>
        <TableRow>
          <TableHead className="w-12 px-2 sm:w-16 sm:px-4">
            <span className="sr-only sm:not-sr-only">Enabled</span>
          </TableHead>
          <TableHead className="px-2 sm:px-4">Name</TableHead>
          <TableHead className="px-2 sm:px-4">
            <StepName name="Trigger" />
          </TableHead>
          <TableHead className="hidden px-2 md:table-cell sm:px-4">
            <StepName name="Prompt" />
          </TableHead>
          <TableHead className="px-2 sm:px-4">
            <StepName name="Action" />
          </TableHead>
          <TableHead className="w-fit whitespace-nowrap px-1">
            {headerAction}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>{children}</TableBody>
    </Table>
  );
}

export function RulePromptCell({ text }: { text: string }) {
  return (
    <TableCell className="hidden max-w-64 px-2 py-3 text-sm text-muted-foreground md:table-cell sm:px-4">
      <Tooltip content={text} hide={!text}>
        <span className="line-clamp-2 whitespace-normal [overflow-wrap:anywhere]">
          {text || "—"}
        </span>
      </Tooltip>
    </TableCell>
  );
}

export function RulesTableRow({
  enabled,
  interactive = true,
  onClick,
  children,
}: {
  enabled: boolean;
  interactive?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <TableRow
      className={`${!enabled ? "bg-muted opacity-60" : ""} ${interactive ? "cursor-pointer" : "cursor-default"}`}
      onClick={onClick}
    >
      {children}
    </TableRow>
  );
}
