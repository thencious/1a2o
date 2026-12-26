import {
  promptScope,
  scopeDescription,
  sharedConversation,
} from "@/utils/automation/prompt-scope";
import { matchTextRule, normalizeText } from "@/utils/automation/activation";
import { commandDefaults, type Workflow } from "@/utils/automation/workspace";

export function resolveMessageCommand(
  text: string,
  rules: Workflow[] = commandDefaults,
) {
  if (text.trimStart() !== text) return null;
  return matchTextRule(
    text,
    rules.filter((r) => r.trigger === "messages.command"),
  );
}
// An input-only command can run immediately. A compound rule must be
// reviewed as a whole and can never recursively open another scheduler.
export function schedulerRule(
  text: string,
  rules: Workflow[],
  mode?: "review",
) {
  const match = resolveMessageCommand(text, rules);
  if (!match?.rule.enabled) return null;
  const actions = match.rule.actions;
  if (!actions.some((a) => a.kind === "general.input")) return null;
  return actions.every(
    (a) =>
      a.kind === "general.input" ||
      (mode === "review" && a.kind !== "messages.later"),
  )
    ? match
    : null;
}

export function matchingMessageCommands(
  text: string,
  rules: Workflow[] = commandDefaults,
) {
  if (!/^\/[^\s]*$/.test(text)) return [];
  const prefix = normalizeText(text);
  return rules
    .flatMap((rule) => {
      const command = rule.command;
      if (
        rule.trigger !== "messages.command" ||
        !rule.enabled ||
        !command ||
        !normalizeText(command).startsWith(prefix)
      )
        return [];
      const scope = promptScope(
        "messages",
        rule,
        !!sharedConversation(rule.actions),
      );
      const description =
        scope.scope === "item"
          ? rule.name
          : `${rule.name} · ${scopeDescription(scope)}`;
      return [{ command, description }];
    })
    .sort(
      (a, b) =>
        Number(normalizeText(b.command) === prefix) -
        Number(normalizeText(a.command) === prefix),
    );
}
