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
export function parseDraftOrLater(text: string) {
  const parsed = resolveMessageCommand(text);
  if (
    !parsed ||
    !["messages.reply", "messages.later"].includes(parsed.action.kind)
  )
    return null;
  return { command: parsed.rule.command!.slice(1), argument: parsed.argument };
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
      const action = rule.actions[0];
      const description =
        rule.name +
        (action.limit
          ? " · last " +
            action.limit +
            (action.kind === "messages.reply" ? " messages" : " lines")
          : "");
      return [{ command, description }];
    })
    .sort(
      (a, b) =>
        Number(normalizeText(b.command) === prefix) -
        Number(normalizeText(a.command) === prefix),
    );
}
