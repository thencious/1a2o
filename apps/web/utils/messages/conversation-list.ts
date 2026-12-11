import { networkName } from "@/utils/beeper/network";
import type { Conversation } from "@/utils/beeper/types";

export function indexConversations<T extends Conversation>(items: T[]) {
  return items.map((item) => ({
    item,
    networks: new Set(
      (item.members ?? [item]).map((member) => networkName(member.network)),
    ),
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
  for (const { item, networks } of entries) {
    if (item.ruleLabel && (!network || networks.has(network)))
      increment(`tag:${item.ruleLabel}`);
    if (!tag || item.ruleLabel === tag) {
      for (const name of networks) increment(`app:${name}`);
    }
  }
  return counts;
}
