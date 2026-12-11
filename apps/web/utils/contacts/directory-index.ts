import { contactNetworkKey, type UnifiedContact } from "./merge";

// A merged person can occur under several networks or source IDs. Index each
// network once per person while keeping the search terms from every source.
export function indexContactDirectory(people: UnifiedContact[]) {
  const bySource = new Map<string, UnifiedContact>();
  const networkCounts = new Map<string, number>();
  const entries = people.map((person) => {
    const networks = new Set<string>();
    const terms = [];
    for (const profile of person.profiles) {
      networks.add(contactNetworkKey(profile.network));
      for (const source of profile.sources) {
        bySource.set(source.key, person);
        terms.push(
          ...Object.values(source.contact),
          source.account.name,
          profile.network,
          ...profile.links,
        );
      }
    }
    for (const network of networks)
      networkCounts.set(network, (networkCounts.get(network) ?? 0) + 1);
    return { person, networks, text: terms.join(" ").toLowerCase() };
  });

  function search(query: string, network: string | null) {
    const text = query.trim().toLowerCase();
    const key = network ? contactNetworkKey(network) : null;
    if (!text && !key) return people;
    return entries
      .filter(
        (entry) =>
          (!key || entry.networks.has(key)) && entry.text.includes(text),
      )
      .map((entry) => entry.person);
  }
  return { bySource, networkCounts, search };
}
