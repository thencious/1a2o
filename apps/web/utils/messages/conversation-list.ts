import { itemLabels } from "@/utils/automation/labels";
import { networkName } from "@/utils/beeper/network";
import type { Conversation } from "@/utils/beeper/types";

export function conversationNetworks(item: Conversation) {
  return new Set(
    (item.members ?? [item]).map((member) => networkName(member.network)),
  );
}

export function indexConversations<T extends Conversation>(items: T[]) {
  return items.map((item) => ({
    item,
    labels: itemLabels(item),
    networks: conversationNetworks(item),
    searchText:
      `${item.title} ${item.preview} ${networkName(item.network)} ${item.network} ${item.account}`.toLowerCase(),
  }));
}

export function conversationCounts(
  entries: ReturnType<typeof indexConversations>,
  network: string | null,
  tag: string | null,
) {
  const counts = new Map<string, number>([["all", entries.length]]);
  function increment(key: string) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const { labels, networks } of entries) {
    if (!network || networks.has(network))
      for (const label of labels) increment(`tag:${label}`);
    if (!tag || labels.includes(tag)) {
      for (const name of networks) increment(`app:${name}`);
    }
  }
  return counts;
}

export function conversationCategories(
  entries: { labels: string[] }[],
  rules: { label: string; enabled: boolean; action?: string }[] = [],
) {
  const categories = new Set<string>();
  for (const rule of rules)
    if (rule.enabled && rule.action !== "actions" && rule.label)
      categories.add(rule.label);
  // Renaming or disabling a rule must not hide previously assigned labels.
  for (const { labels } of entries)
    for (const label of labels) categories.add(label);
  return [...categories];
}
