import { SystemType } from "@/generated/prisma/enums";
import type { RuleWithActions } from "@/utils/types";
import { sortRulesByCanonicalOrder } from "@/utils/rule/sort";
import { mailboxCandidates, providerLabelId } from "./mail-workflows";
import { matchContext } from "./prompt-scope";
import { selectRuleActions } from "./rule-labels";
import {
  matchesEvent,
  type Workflow,
  type RuleAction,
  type RuleEvent,
} from "./workspace";
import type { WorkflowConfig } from "./workspace-store";

type HistoryRule = {
  id: string;
  ruleId: string | null;
  name: string;
  instructions: string | null;
  actions: {
    label: string | null;
    labelId?: string | null;
    step?: number;
  }[];
  cold?: boolean;
  workflow?: Workflow;
};

function historyLabel(
  action: RuleAction,
): action is RuleAction & { label: string } {
  return (
    action.kind === "mail.label" &&
    !action.target &&
    !action.transform &&
    !!action.label
  );
}

// This worker only recolors old email. Never run a chain, draft or archive
// during backfill, even if those steps share a rule with a label.
export function historyRules(
  records: RuleWithActions[],
  mailboxId: string,
  book?: WorkflowConfig,
) {
  const links = book?.mailOrigins;
  const retained = records.filter(
    (row) => !links || !Object.hasOwn(links, row.id),
  );
  const rows = book ? sortRulesByCanonicalOrder(retained) : retained;
  const native = rows.flatMap((row) => {
    if (
      row.systemType === SystemType.AWAITING_REPLY ||
      row.systemType === SystemType.ACTIONED
    )
      return [];
    const actions = row.actions
      .filter((a) => a.type === "LABEL")
      .map(({ label, labelId }) => ({ label, labelId }));
    if (!actions.length) return [];
    return [
      {
        id: row.id,
        ruleId: row.id,
        name: row.name,
        instructions: row.instructions,
        actions,
        cold: row.systemType === SystemType.COLD_EMAIL,
      },
    ];
  });
  if (!book) {
    const index = new Map(native.map((r) => [r.id, r]));
    return {
      rules: native as HistoryRule[],
      ordered: sortRulesByCanonicalOrder(retained).flatMap(
        (r) => index.get(r.id) ?? [],
      ) as HistoryRule[],
    };
  }
  const rules: HistoryRule[] = [...native];
  const origins = new Map(records.map((row) => [row.id, row]));
  for (const workflow of mailboxCandidates(
    book,
    mailboxId,
    "Incoming",
    "Historical",
  )) {
    // A batch does not have another tab's context and cannot run writing
    // steps. Never treat a condition we cannot evaluate as an automatic hit.
    if (
      workflow.prompt?.trim() &&
      (matchContext("mail", workflow) === "live" ||
        workflow.promptSteps?.includes("write"))
    )
      continue;
    const origin =
      links?.[workflow.id] === mailboxId ? origins.get(workflow.id) : undefined;
    const actions = workflow.actions.flatMap((a, step) =>
      historyLabel(a)
        ? [{ label: a.label, labelId: providerLabelId(origin, a.label), step }]
        : [],
    );
    if (!actions.length) continue;
    rules.push({
      id: workflow.id,
      ruleId: origin?.id ?? null,
      name: workflow.name,
      instructions: workflow.prompt ?? null,
      actions,
      workflow,
    });
  }
  return { rules, ordered: rules };
}

export function selectHistoryLabels(
  ordered: HistoryRule[],
  offered: Set<string>,
  item: RuleEvent,
) {
  const cold = ordered.find((r) => r.cold && offered.has(r.id));
  if (cold) return [cold];
  const matches = ordered.filter((r) =>
    r.workflow
      ? matchesEvent(r.workflow, "mail.inbox", item) &&
        (!r.instructions?.trim() || offered.has(r.id))
      : offered.has(r.id),
  );
  const { chosen } = selectRuleActions(
    matches.flatMap((row) => row.workflow ?? []),
    () => true,
    item,
    historyLabel,
  );
  return matches.flatMap((rule) => {
    if (!rule.workflow) return [rule];
    const selected = chosen.get(rule.id);
    const actions = rule.actions.filter((a, index) =>
      selected?.has(a.step ?? index),
    );
    return actions.length ? [{ ...rule, actions }] : [];
  });
}

export function savedHistoryRuleId(row: {
  ruleId: string | null;
  matchMetadata?: unknown;
}) {
  const meta = row.matchMetadata;
  return meta &&
    typeof meta === "object" &&
    "workflowId" in meta &&
    typeof meta.workflowId === "string"
    ? meta.workflowId
    : row.ruleId;
}

export function historyDecisionCurrent(
  row: {
    ruleId: string | null;
    matchMetadata?: unknown;
    actionItems: { label: string | null }[];
  },
  rules: HistoryRule[],
  book: WorkflowConfig,
) {
  const id = savedHistoryRuleId(row);
  const rule = rules.find((r) => r.id === id);
  if (!rule) return false;
  const meta = row.matchMetadata;
  if (
    meta &&
    typeof meta === "object" &&
    "activeSince" in meta &&
    meta.activeSince !== book.since[rule.id]
  )
    return false;
  return row.actionItems.every((item) =>
    rule.actions.some((a) => a.label === item.label),
  );
}
