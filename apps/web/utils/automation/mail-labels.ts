import type { EmailProvider } from "@/utils/email/types";
import type { ParsedMessage } from "@/utils/types";
import { triggerGroups } from "./trigger-logic";
import type { Workflow } from "./workspace";

type Provider = Pick<EmailProvider, "getLabels">;
type Mail = Pick<ParsedMessage, "labelIds">;

// Gmail returns IDs, while Outlook can supply a mix of category names and IDs.
// Share one lookup across all pages of a poll or backfill, only when needed.
export function mailLabelReader(
  provider: Provider,
  rules: readonly Workflow[] | undefined,
  mailboxId: string,
) {
  const needed = rules?.some(
    (rule) =>
      rule.enabled &&
      (!rule.mailboxId || rule.mailboxId === mailboxId) &&
      (triggerGroups(rule).some((group) =>
        group.filters.some((f) => f.field === "labels"),
      ) ||
        rule.prompt?.includes("{labels}") ||
        JSON.stringify(rule.actions).includes("{labels}")),
  );
  return messageLabelNames(provider, !!needed);
}

export function messageLabelNames(provider: Provider, needed = true) {
  let index: Promise<Map<string, string>> | undefined;
  return async ({ labelIds }: Mail) => {
    if (!needed || !labelIds) return;
    if (!labelIds.length) return [];
    index ??= provider
      .getLabels({ includeHidden: true })
      .then((labels) => new Map(labels.map((label) => [label.id, label.name])));
    const names = await index;
    return [...new Set(labelIds.map((id) => names.get(id) || id))];
  };
}
