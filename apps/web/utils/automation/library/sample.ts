import { blankWorkflow, type RuleTemplate } from "../examples";
import { triggerDomain } from "../workspace";

export type RuleSample = RuleTemplate & {
  example: string;
  asArgument?: boolean;
};

// Keep the demonstration out of the saved workflow. Every use creates
// fresh IDs and editable copies of the same actions as a hand-written rule.
export function copySample(sample: RuleSample, mailboxId?: string) {
  const rule = blankWorkflow(triggerDomain(sample.trigger), sample);
  if (rule.trigger === "mail.inbox") rule.mailboxId = mailboxId;
  return rule;
}
