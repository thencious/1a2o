import { describe, expect, it } from "vitest";
import {
  defaultRules,
  resolveRuleChoices,
  saveLocalRules,
  type RuleItem,
} from "./local-rules";

const items: RuleItem[] = [
  { id: "chat-1", title: "Conversation", text: "Test", version: "1" },
];
describe("local labeling rules", () => {
  it("applies the configured Label as action rather than a model-generated label", () => {
    const rules = defaultRules("messages").map((rule) =>
      rule.id === "business" ? { ...rule, label: "Client work" } : rule,
    );
    const result = resolveRuleChoices(
      { results: [{ id: "chat-1", ruleIds: ["business"], label: "invented" }] },
      rules,
      items,
    );
    expect(result.get("chat-1")?.label).toBe("Client work");
  });
  it("rejects missing, duplicate, unknown, and disabled matches", () => {
    const rules = defaultRules("messages").map((rule) => ({
      ...rule,
      enabled: rule.id !== "business",
    }));
    for (const results of [
      [],
      [{ id: "chat-1", ruleIds: ["unknown"] }],
      [{ id: "chat-1", ruleIds: ["casual", "casual"] }],
      [{ id: "chat-1", ruleId: "casual" }],
      [{ id: "chat-1", ruleIds: ["business"] }],
      [
        { id: "chat-1", ruleIds: ["casual"] },
        { id: "chat-1", ruleIds: ["notification"] },
      ],
    ])
      expect(() => resolveRuleChoices({ results }, rules, items)).toThrow();
  });
  it("keeps unmatched conversations unlabeled and separates calendar rules", () => {
    expect(
      resolveRuleChoices(
        { results: [{ id: "chat-1", ruleIds: [] }] },
        defaultRules("messages"),
        items,
      ).get("chat-1")?.label,
    ).toBeNull();
    expect(defaultRules("calendars")).toEqual([]);
  });
  it("can rename or replace any category and only applies it when its prompt matches", () => {
    const rules = defaultRules("messages");
    expect(
      rules.every((r) => r.condition.trim() && r.matchPolicy === "all"),
    ).toBe(true);
    rules[3] = { ...rules[3], id: "later", name: "Review", label: "Triage" };
    const labels = (ruleIds: string[]) =>
      resolveRuleChoices(
        { results: [{ id: items[0].id, ruleIds }] },
        rules,
        items,
      ).get(items[0].id)?.labels;
    expect(labels([])).toEqual([]);
    expect(labels(["later"])).toEqual(["Triage"]);
    rules[3].condition = "Project updates";
    expect(labels(["later", "business"])).toEqual(["Business", "Triage"]);
  });
  it("rejects duplicate rule IDs on save", () => {
    const rule = defaultRules("messages")[0];
    expect(
      saveLocalRules.safeParse({
        domain: "messages",
        revision: "x",
        enabled: true,
        rules: [rule, rule],
      }).success,
    ).toBe(false);
  });
});

it("respects exclusive All in the compact classification path", () => {
  const rules = defaultRules("messages").map((rule, index) =>
    index === 2 ? { ...rule, exclusiveGroup: "All" } : rule,
  );
  const matches = resolveRuleChoices(
    { results: [{ id: items[0].id, ruleIds: rules.map((r) => r.id) }] },
    rules,
    items,
  );
  expect(matches.get(items[0].id)?.labels).toEqual([rules[2].label]);
});
