import { it, expect } from "vitest";
import { selectWithPending, type MatchPolicy } from "./rule-priority";

it("evaluates each condition at most once, even for exclusive rules and repeated provider evidence", () => {
  const rules = [
    { id: "single", policy: "first" as const },
    { id: "specific", policy: "all" as const },
  ];
  const calls = new Set<string>();
  const answer = selectWithPending(
    [...rules, ...rules],
    (r) => {
      if (calls.has(r.id)) throw new Error("Duplicate decision");
      calls.add(r.id);
      return r.id === "single";
    },
    (r) => r.policy,
  );
  expect(answer.selected).toEqual([rules[0]]);
  expect(answer.pending).toEqual([]);
});

it("commits only winners that stay valid for every resolution of outstanding conditions", () => {
  type Entry = { id: string; policy?: MatchPolicy; hit: boolean | undefined };
  const options = ["all", "first", undefined] as const;
  for (let n = 0; n < 9 ** 4; n++) {
    const rules: Entry[] = Array.from({ length: 4 }, (_, i) => {
      const value = Math.floor(n / 9 ** i) % 9;
      return {
        id: String(i),
        policy: options[value % 3],
        hit: [false, true, undefined][Math.floor(value / 3)],
      };
    });
    const answers = selectWithPending(
      rules,
      (r) => r.hit,
      (r) => r.policy,
    );
    const unknown = rules.filter((r) => r.hit === undefined);
    const results = Array.from({ length: 2 ** unknown.length }, (_, mask) => {
      const hits = rules.filter(
        (r) => r.hit ?? !!(mask & (1 << unknown.indexOf(r))),
      );
      const winner = hits.find((r) => r.policy === "first");
      return new Set(hits.filter((r) => r.policy !== "first" || r === winner));
    });
    const sure = rules.filter((r) => results.every((s) => s.has(r)));
    const possible = rules.filter(
      (r) => !sure.includes(r) && results.some((s) => s.has(r)),
    );
    if (
      JSON.stringify([answers.selected, answers.pending]) !==
      JSON.stringify([sure, possible])
    ) {
      expect(answers, JSON.stringify(rules)).toEqual({
        selected: sure,
        pending: possible,
      });
    }
  }
});

it("resolves each group independently, including earlier unanswered conditions", () => {
  const rows = [
    { id: "to-reply", exclusiveGroup: "  Thread   Status ", hit: undefined },
    { id: "urgent", exclusiveGroup: "Priority", hit: true },
    { id: "awaiting", exclusiveGroup: "thread status", hit: true },
    { id: "normal", exclusiveGroup: "priority", hit: true },
    { id: "later", exclusiveGroup: "Thread Status", hit: true },
    { id: "receipt", matchPolicy: "all" as const, hit: true },
    { id: "follow-up", matchPolicy: "first" as const, hit: true },
    { id: "another", matchPolicy: "first" as const, hit: true },
    {
      id: "newsletter",
      matchPolicy: "first" as const,
      exclusiveGroup: null,
      hit: true,
    },
  ];
  const winners = selectWithPending(
    rows,
    (r) => r.hit,
    (r) => r,
  );
  expect(winners.selected.map((r) => r.id)).toEqual([
    "urgent",
    "receipt",
    "follow-up",
    "newsletter",
  ]);
  expect(winners.pending.map((r) => r.id)).toEqual(["to-reply", "awaiting"]);
  const completed = selectWithPending(
    rows,
    (r) => r.hit ?? false,
    (r) => r,
  );
  expect(completed.selected.map((r) => r.id)).toEqual([
    "urgent",
    "awaiting",
    "receipt",
    "follow-up",
    "newsletter",
  ]);
  expect(completed.pending).toEqual([]);
});
