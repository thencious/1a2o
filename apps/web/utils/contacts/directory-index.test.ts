import { it, expect } from "vitest";
import { indexContactDirectory } from "./directory-index";
import { mergeContacts } from "./merge";

it("indexes all source IDs, search terms and networks of a merged contact", () => {
  const accounts = ["LinkedIn", "WhatsApp"].map((network, index) => ({
    id: network,
    network,
    name: network,
    pages: 1,
    fetchedAt: "2026-01-01",
    contacts: [
      {
        id: String(index),
        name: "Alex Example",
        email: index ? "alias@example.com" : "alex@example.com",
      },
    ],
  }));
  const people = mergeContacts(accounts);
  const directory = indexContactDirectory(people);
  expect(people).toHaveLength(1);
  expect(directory.search(" ALIAS@", "linkedin")).toEqual(people);
  expect(directory.search("alias@", "SMS")).toEqual([]);
  expect([...directory.networkCounts.values()]).toEqual([1, 1]);
  expect(directory.bySource.get(JSON.stringify(["WhatsApp", "1"]))).toBe(
    people[0],
  );
});
