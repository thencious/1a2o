import { cooldownSchema, oneDay } from "./cooldown";
import { selectRuleActions } from "./rule-labels";
import { z } from "zod";
import { resultReferenceIssue } from "./operation-input";
import {
  actionProblem,
  ruleAction,
  type RuleAction,
  maxRules,
  maxActions,
  priorityFields,
} from "./workspace";

export const ruleDomain = z.enum(["messages", "calendars"]);
export type RuleDomain = z.infer<typeof ruleDomain>;
export const localRule = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().trim().min(1).max(100),
    condition: z.string().trim().max(8000),
    ...priorityFields,
    cooldownMs: cooldownSchema,
    labelGroup: ruleAction.shape.labelGroup,
    action: z.enum(["label", "actions"]),
    label: z.string().trim().max(60),
    steps: z.array(ruleAction).max(maxActions).optional(),
    enabled: z.boolean(),
  })
  .refine(
    (r) => (r.action === "label" ? Boolean(r.label) : Boolean(r.steps?.length)),
    "Choose an action or enter a label.",
  );
export type LocalRule = z.infer<typeof localRule>;
export const saveLocalRules = z
  .object({
    domain: ruleDomain,
    revision: z.string(),
    enabled: z.boolean(),
    rules: z.array(localRule).max(maxRules),
  })
  .refine(
    (value) =>
      new Set(value.rules.map((rule) => rule.id)).size === value.rules.length,
    "Automation IDs must be unique.",
  )
  .superRefine(({ domain, rules }, ctx) => {
    for (const rule of rules) {
      const offset = rule.action === "label" ? 1 : 0;
      if (offset + (rule.steps?.length ?? 0) > maxActions)
        ctx.addIssue({
          code: "custom",
          message: `An automation can have up to ${maxActions} actions.`,
        });
      for (const [index, action] of (rule.steps ?? []).entries()) {
        const message =
          resultReferenceIssue(action, index + offset) ??
          actionProblem(action, domain);
        if (message) ctx.addIssue({ code: "custom", message });
      }
    }
  });
export type RuleItem = {
  id: string;
  title: string;
  text: string;
  account?: string;
  network?: string;
  timing?: string;
  version: string;
};
export type SnapshotVersion = { sourceAt?: number; observedAt?: number };
export type RuleResult = SnapshotVersion & {
  fingerprint: string;
  occurrence?: string;
  revision: string;
  label?: string | null;
  labels?: string[];
  ruleIds?: string[];
  ruleId?: string | null;
  at: string;
  lastAttemptAt?: string;
  held?: string[];
  liveTitle?: string;
};
export type RuleHistory = {
  id: string;
  title: string;
  label: string | null;
  ruleName: string;
  at: string;
};
export type RuleSettings = {
  revision: string;
  enabled: boolean;
  rules: LocalRule[];
  history: RuleHistory[];
  results: Record<string, RuleResult>;
  activeSince?: Record<string, number>;
  assignedLabels?: Record<string, string | string[]>;
  assignmentEvents?: Record<string, string>;
  assignedAt?: Record<string, number | [string, number][]>;
  retryAt: number;
  lastError?: string;
};

export const unmatchedCondition =
  "Match only when the item fits none of the other supplied categories.";

export function defaultRules(domain: RuleDomain): LocalRule[] {
  if (domain === "calendars") return [];
  return [
    {
      id: "business",
      name: "Business conversations",
      condition:
        "Work, clients, professional collaboration, recruiting, business opportunities, or professional networking. Judge the purpose of the whole conversation, not isolated words or the network alone.",
      label: "Business",
    },
    {
      id: "casual",
      name: "Casual conversations",
      condition:
        "Personal conversations with friends or family, social plans, hobbies, gaming, or informal group discussions unrelated to work.",
      label: "Casual",
    },
    {
      id: "notification",
      name: "Notifications",
      condition:
        "Automated or transactional messages such as verification codes, delivery updates, receipts, account alerts, or automated announcements, rather than a conversation with a person.",
      label: "Notification",
    },
    {
      id: "other",
      name: "Other conversations",
      condition: unmatchedCondition,
      label: "Other",
    },
  ].map((rule) => ({
    matchPolicy: "all" as const,
    cooldownMs: oneDay,
    ...rule,
    action: "label" as const,
    enabled: true,
  }));
}

// Both the compact classifier and the saved workflow use the same label
// action, including an explicit opt-out from a previously inferred group.
export function compactLabel(domain: RuleDomain, rule: LocalRule): RuleAction {
  return {
    kind: `${domain}.label`,
    label: rule.label,
    ...(rule.labelGroup && { labelGroup: rule.labelGroup }),
    ...(rule.exclusiveGroup !== undefined && {
      exclusiveGroup: rule.exclusiveGroup,
    }),
  };
}

const selection = z.object({
  id: z.string(),
  ruleIds: z.array(z.string()).max(250),
});
export function resolveRuleChoices(
  raw: unknown,
  rules: LocalRule[],
  items: Pick<RuleItem, "id">[],
  domain: RuleDomain = "messages",
) {
  const { results } = z
    .object({
      results: z.array(selection),
    })
    .parse(raw);
  const byId = new Map(results.map((r) => [r.id, r.ruleIds]));
  if (byId.size !== results.length || results.length !== items.length)
    throw new Error("The classifier omitted or duplicated an item.");
  const enabled = rules
    .filter((r) => r.enabled)
    .map((rule) => ({
      ...rule,
      actions:
        rule.action === "label"
          ? [compactLabel(domain, rule), ...(rule.steps ?? [])]
          : (rule.steps ?? []),
    }));
  const known = new Set(enabled.map((r) => r.id));
  return new Map(
    items.map((item) => {
      const ids = byId.get(item.id);
      if (!ids) throw new Error("The classifier omitted an item.");
      const hits = new Set(ids);
      if (hits.size !== ids.length || ids.some((id) => !known.has(id)))
        throw new Error(
          "The classifier returned a duplicate or unknown automation.",
        );
      // A batch of conditions from the full engine has no actions yet.
      // Only apply label priority to compact rules that actually have them.
      const qualifying = enabled.filter(
        (r) => !r.condition.trim() || hits.has(r.id),
      );
      const { chosen } = selectRuleActions(qualifying, () => true, {
        itemId: item.id,
      });
      const matches = qualifying.filter(
        (r) => !r.actions.length || chosen.has(r.id),
      );
      const labels = [
        ...new Set(
          matches.flatMap((r) =>
            r.action === "label" && chosen.get(r.id)?.has(0) ? [r.label] : [],
          ),
        ),
      ];
      return [
        item.id,
        {
          ruleIds: matches.map((r) => r.id),
          ruleId: matches[0]?.id ?? null,
          labels,
          label: labels[0] ?? null,
          ruleName:
            matches.map((r) => r.name).join(" · ") || "No matching automation",
        },
      ] as const;
    }),
  );
}
