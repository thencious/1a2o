import {
  promptScope,
  scopeDescription,
  sharedConversation,
} from "@/utils/automation/prompt-scope";
import {
  matchTypedAutomation,
  normalizeText,
} from "@/utils/automation/activation";
import { commandDefaults, type Workflow } from "@/utils/automation/workspace";

export function resolveMessageCommand(
  text: string,
  rules: Workflow[] = commandDefaults,
) {
  if (text.trimStart() !== text) return null;
  return matchTypedAutomation(
    text,
    rules.filter(
      (r) =>
        r.trigger === "messages.command" ||
        r.trigger === "all.command" ||
        r.trigger === "all.slash",
    ),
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
  // Only the main composer can hand off a conversation to the assistant.
  if (actions.some((a) => a.kind === "general.chat")) return null;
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
  if (!text.startsWith("/")) return [];
  const prefix = normalizeText(text) + (/\s$/u.test(text) ? " " : "");
  const seen = new Set<string>();
  return rules
    .flatMap((rule) => {
      const command = rule.command;
      if (
        !command ||
        (rule.trigger !== "messages.command" && rule.trigger !== "all.command")
      )
        return [];
      const name = normalizeText(command);
      if (!name.startsWith(prefix) || seen.has(name)) return [];
      seen.add(name);
      if (!rule.enabled) return [];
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
