import {
  boundTrigger,
  highlightTrigger,
  highlightedContext,
  matchTypedAutomation,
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
  if (highlightTrigger(trigger)) {
    const selected = highlightedContext(item.selection ?? item.text);
    if (!selected.text) return [];
    return rules
      .filter((r) => r.trigger === trigger && r.enabled)
      .map((binding) => ({
        binding,
        item: { ...item, ...selected, id: `${item.id}-${binding.id}` },
      }));
  }
  if (trigger === "all.slash") {
    const match = matchTypedAutomation(item.text, rules);
    if (match?.rule.trigger !== trigger || !match.rule.enabled) return [];
    return [
      {
        binding: match.rule,
        item: { ...item, argument: match.argument, text: match.argument },
      },
    ];
  }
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
