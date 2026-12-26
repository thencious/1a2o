import { useState } from "react";
import { MessageSquareText, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RuleHelp } from "@/components/RuleHelp";
import { LogicalOperator, SystemType } from "@/generated/prisma/enums";
import { ConditionType } from "@/utils/config";
import { isConversationStatusType } from "@/utils/reply-tracker/conversation-status-config";
import type { ZodCondition } from "@/utils/actions/rule.validation";
import { setProviderPrompt } from "@/utils/condition";
import type { Trigger } from "@/utils/automation/workspace";
import { RuleOptions } from "../automation/RuleOptions";
import { RuleTrigger } from "../automation/RuleTrigger";
import { PromptControls } from "../automation/PromptControls";
import { RuleSectionCard } from "./RuleSectionCard";
import { field } from "../automation/RuleDestination";

const filters = { from: "From", to: "To", subject: "Subject", body: "Body" };
type Field = keyof typeof filters;
const fields = Object.keys(filters) as Field[];

// The provider stores one AI condition alongside its static filters. Leave
// the provider representation intact, while editing each in its own section.
type ConditionProps = {
  conditions: ZodCondition[];
  systemType?: SystemType | null;
  operator?: LogicalOperator | null;
  change: (next: ZodCondition[]) => void;
  changeOperator: (next: LogicalOperator) => void;
};

export function ProviderRuleInputs({
  runOnThreads,
  changeThreads,
  onWorkspaceTrigger,
  errors,
  ...filters
}: ConditionProps & {
  runOnThreads?: boolean | null;
  changeThreads: (value: boolean) => void;
  onWorkspaceTrigger?: (trigger: Trigger, prompt?: string) => void;
  errors?: React.ReactNode;
}) {
  const { conditions, change } = filters;
  const prompt =
    conditions.find((c) => c.type === ConditionType.AI)?.instructions ?? "";
  return (
    <>
      <RuleTrigger
        domain="mail"
        value={runOnThreads ? "inbox" : "thread"}
        offerMailbox
        optionsOnly={!onWorkspaceTrigger}
        onChange={(trigger) => {
          if (trigger === "inbox" || trigger === "thread")
            changeThreads(trigger === "inbox");
          else onWorkspaceTrigger?.(trigger, prompt || undefined);
        }}
      >
        <ConditionSteps {...filters} />
      </RuleTrigger>
      <RuleSectionCard
        icon={MessageSquareText}
        color="violet"
        title="Prompt"
        optional
        errors={errors}
      >
        <textarea
          aria-label="Prompt"
          value={prompt}
          onChange={(e) =>
            change(setProviderPrompt(conditions, e.target.value))
          }
          className={`${field} resize-y leading-relaxed placeholder:text-muted-foreground`}
          rows={3}
          placeholder="Describe what to check in the email."
        />
        <PromptControls
          source="mail"
          settings={{}}
          fixed="Mail automations with provider-managed context use a fixed scope. Create an automation in Tools → Automation to choose a different scope."
        />
      </RuleSectionCard>
    </>
  );
}

function ConditionSteps({
  conditions,
  systemType,
  operator,
  change,
  changeOperator,
}: ConditionProps) {
  const rows = conditions.flatMap((row, index) =>
    row.type === ConditionType.STATIC ? [{ row, index }] : [],
  );
  const [expanded, setExpanded] = useState(!!rows.length);
  const fixed =
    systemType === SystemType.COLD_EMAIL ||
    isConversationStatusType(systemType);
  if (fixed && !rows.length) return null;
  const used = (key: Field) => rows.some(({ row }) => row[key] != null);
  const available = fields.find((key) => !used(key));
  const prompt = conditions.find((row) => row.type === ConditionType.AI);
  return (
    <div className="space-y-2">
      <RuleOptions
        section="Trigger"
        summary={
          rows.length
            ? `${rows.length} filter${rows.length === 1 ? "" : "s"}`
            : ""
        }
        expanded={expanded}
        onToggle={() => setExpanded(!expanded)}
      />
      {expanded && (
        <>
          {rows.length > 0 && prompt?.instructions?.trim() && (
            <select
              aria-label="Match filters and prompt"
              className={field}
              value={operator ?? LogicalOperator.AND}
              onChange={(e) =>
                changeOperator(e.target.value as LogicalOperator)
              }
            >
              <option value={LogicalOperator.AND}>
                Match filters AND prompt
              </option>
              <option value={LogicalOperator.OR}>
                Match filters OR prompt
              </option>
            </select>
          )}
          {rows.map(({ row, index }) => {
            const key = fields.find((f) => row[f] != null);
            const update = (next: ZodCondition) =>
              change(conditions.map((r, i) => (index === i ? next : r)));
            return (
              <div key={index} className="flex min-w-0 items-center gap-2">
                <select
                  className={`${field} w-auto pr-8`}
                  value={key ?? ""}
                  aria-label="Filter field"
                  onChange={(e) =>
                    update({ type: ConditionType.STATIC, [e.target.value]: "" })
                  }
                >
                  {!key && (
                    <option value="" disabled>
                      Field
                    </option>
                  )}
                  {fields.map((f) => (
                    <option key={f} value={f} disabled={f !== key && used(f)}>
                      {filters[f]}
                    </option>
                  ))}
                </select>
                {key && (
                  <input
                    className={field}
                    aria-label={filters[key]}
                    value={row[key] ?? ""}
                    onChange={(e) => update({ ...row, [key]: e.target.value })}
                    placeholder={
                      key === "from" || key === "to"
                        ? "name@example.com"
                        : "Text to match"
                    }
                  />
                )}
                <Button
                  type="button"
                  size="iconSm"
                  variant="ghost"
                  aria-label="Remove condition"
                  onClick={() => {
                    const next = conditions.filter((_, i) => i !== index);
                    change(
                      next.length
                        ? next
                        : [{ type: ConditionType.AI, instructions: "" }],
                    );
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            );
          })}
          {!fixed && (
            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!available}
                onClick={() => {
                  if (available)
                    change([
                      ...conditions,
                      { type: ConditionType.STATIC, [available]: "" },
                    ]);
                }}
              >
                <Plus className="size-4" />
                Add condition
              </Button>
              <RuleHelp
                label="Mail filters"
                className="text-xs text-muted-foreground"
                detail="Sender and recipient filters support multiple addresses separated by a comma, a pipe or OR. Provider filters are evaluated together."
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
