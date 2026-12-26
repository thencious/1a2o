import {
  boundTrigger,
  hotkeyTrigger,
  matchHotkeyRule,
  matchTextRule,
} from "./activation";
import { checklistEntries } from "./checklist";
import type { Trigger, RuleEvent, Workflow } from "./workspace";

export type RulePreview = {
  ruleId: string;
  sample: number;
  index: number;
  output?: string;
  title?: string;
  needsResult?: boolean;
};

type Sample = { item: RuleEvent; binding?: Workflow };

// Give the client and server the same sample boundaries and trigger identity.
// The command itself is never part of the conversation supplied to a prompt.
export function sampleCases(
  trigger: Trigger,
  item: RuleEvent,
  rules: Workflow[],
): Sample[] {
  if (boundTrigger(trigger)) {
    const available = rules.filter((r) => r.trigger === trigger && r.enabled);
    const match = hotkeyTrigger(trigger)
      ? { rule: matchHotkeyRule(item.text, available), argument: "" }
      : matchTextRule(item.text, available);
    if (!match?.rule) return [];
    const { rule, argument } = match;
    const sourceText = item.sourceText ?? "";
    return [
      {
        binding: rule,
        item: {
          ...item,
          argument,
          text: argument || item.selection || item.input || sourceText,
          sourceText,
        },
      },
    ];
  }
  if (trigger === "agents.run")
    return rules
      .filter((r) => r.trigger === trigger && r.enabled)
      .map((rule) => ({
        binding: rule,
        item: {
          ...item,
          id: `${item.id}-${rule.id}`,
          title: rule.name,
          text: rule.name,
        },
      }));
  if (trigger === "notes.checklist")
    return checklistEntries(item.text).map(({ text }, index) => ({
      item: { ...item, id: `${item.id}-${index}`, text },
    }));
  return [{ item }];
}
