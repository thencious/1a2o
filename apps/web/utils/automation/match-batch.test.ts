import { beforeEach, expect, it, vi } from "vitest";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
import { matchLocalRules } from "./match-batch";
import type { RuleSettings } from "./local-rules";

vi.mock("@/utils/ai-routing/dispatch", () => ({ actionCompletion: vi.fn() }));

const ruleId = "4bac9fc5-7d82-4f27-956b-d940faf3c26b";
const rules: RuleSettings["rules"] = [ruleId, "r0"].map((id, index) => ({
  id,
  name: `Example ${index}`,
  enabled: true,
  condition: `Condition ${index}`,
  label: `Label ${index}`,
  action: "label",
  matchPolicy: "all",
}));
const items = [
  { id: "match", title: "One", text: "one", version: "1" },
  { id: "unknown-item", title: "Two", text: "two", version: "1" },
];

beforeEach(() => {
  vi.resetAllMocks();
});

function reply(results: Array<{ id: string; ruleIds: string[] }>) {
  return Response.json({
    choices: [{ message: { content: JSON.stringify({ results }) } }],
  });
}

it("keeps long IDs out of matching and restores overlapping hits in rule order without alias collisions", async () => {
  let requestIds: string[] = [];
  vi.mocked(actionCompletion).mockImplementationOnce(
    async (_user, _url, init) => {
      const messages = JSON.parse(String(init.body)).messages;
      requestIds = JSON.parse(messages[1].content).rules.map(
        (r: { id: string }) => r.id,
      );
      return reply([
        { id: "1", ruleIds: [] },
        { id: "0", ruleIds: [...requestIds].reverse() },
      ]);
    },
  );
  const actual = await matchLocalRules("messages", rules, items);
  expect(new Set(requestIds).size).toBe(2);
  expect(requestIds).not.toContain(ruleId);
  expect(actual.get("match")?.ruleIds).toEqual([ruleId, "r0"]);
  expect(actual.get("unknown-item")?.ruleIds).toEqual([]);
});

it("rejects an invented item ID even if an actual item has a fallback-like ID", async () => {
  vi.mocked(actionCompletion).mockResolvedValueOnce(
    reply([
      { id: "0", ruleIds: [] },
      { id: "91", ruleIds: [] },
    ]),
  );
  await expect(matchLocalRules("mail", rules, items)).rejects.toThrow();
});

it("rejects a fabricated rule instead of applying it to a real item", async () => {
  vi.mocked(actionCompletion).mockResolvedValueOnce(
    reply([
      { id: "0", ruleIds: ["r350"] },
      { id: "1", ruleIds: [] },
    ]),
  );
  await expect(matchLocalRules("mail", rules, items)).rejects.toThrow();
});

it("keeps structured observations separate from JSON-looking user text and maps reversed responses back to the correct items", async () => {
  const context = {
    mailbox: "me@example.org",
    current: { from: "sender@example.org", content: "Can you check?" },
    previousNewestFirst: [{ from: "me@example.org", content: "Sent" }],
  };
  const literal = JSON.stringify({ current: { content: "A quoted record" } });
  vi.mocked(actionCompletion).mockImplementationOnce(
    async (_user, _url, init) => {
      const { messages } = JSON.parse(String(init.body));
      const body = JSON.parse(messages[1].content);
      expect(body.items[0].text).toEqual(context);
      expect(body.items[1].text).toBe(literal);
      expect(body.items[2].text).toBe("a".repeat(16_000));
      return reply([
        { id: "2", ruleIds: [] },
        { id: "1", ruleIds: [body.rules[1].id] },
        { id: "0", ruleIds: [body.rules[0].id] },
      ]);
    },
  );
  const results = await matchLocalRules("mail", rules, [
    { ...items[0], text: context },
    { ...items[1], text: literal },
    { ...items[1], id: "long", text: `${"a".repeat(16_000)}overflow` },
  ]);
  expect(results.get(items[0].id)?.ruleIds).toEqual([ruleId]);
  expect(results.get(items[1].id)?.ruleIds).toEqual(["r0"]);
  expect(results.get("long")?.ruleIds).toEqual([]);
});

it("reserves short references owned by a different rule before assigning request IDs", async () => {
  const reserved = { ...rules[1], id: "#1" };
  vi.mocked(actionCompletion).mockImplementationOnce(
    async (_user, _url, init) => {
      const { messages } = JSON.parse(String(init.body));
      const request = JSON.parse(messages[1].content);
      expect(request.rules.map(({ id }: { id: string }) => id)).toEqual([
        "#2",
        "#1",
      ]);
      return reply([
        { id: "0", ruleIds: ["#1"] },
        { id: "1", ruleIds: ["#2"] },
      ]);
    },
  );
  const result = await matchLocalRules("mail", [rules[0], reserved], items);
  expect(result.get("match")?.ruleIds).toEqual(["#1"]);
  expect(result.get("unknown-item")?.ruleIds).toEqual([ruleId]);
});

it("sends only complete, newest context records within the item budget without altering the original history", async () => {
  const recent = { from: "client", content: "recent ".repeat(540) };
  const older = { from: "me", content: "older ".repeat(470) };
  const oldest = {
    from: "client",
    content: "Do not skip over the omitted message",
  };
  const thread = {
    current: { from: "me", content: "Checking on your request." },
    previousNewestFirst: [recent, older, oldest],
  };
  vi.mocked(actionCompletion).mockImplementationOnce(
    async (_user, _url, init) => {
      const { messages } = JSON.parse(String(init.body));
      const [entry] = JSON.parse(messages[1].content).items;
      expect(entry.text).toEqual({ ...thread, previousNewestFirst: [recent] });
      expect(JSON.stringify(entry.text).length).toBeLessThanOrEqual(6000);
      return reply([{ id: "0", ruleIds: [] }]);
    },
  );
  await matchLocalRules("mail", rules, [{ ...items[0], text: thread }]);
  expect(thread.previousNewestFirst).toEqual([recent, older, oldest]);
});
