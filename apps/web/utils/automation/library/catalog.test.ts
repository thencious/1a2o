import { describe, expect, it } from "vitest";
import { saveRuleBook } from "@/utils/actions/workspace-rules.validation";
import {
  activationConflict,
  hotkeyTrigger,
  matchHotkeyRule,
  matchTextRule,
  textTrigger,
} from "../activation";
import { prepareRuleSave } from "../prompt-review";
import { workflowValue } from "../rule-editor";
import { defaultTaskWorkflows } from "../task-workflows";
import { timerGraphProblem, timersIn } from "../timers";
import {
  commandDefaults,
  domains,
  expand,
  matchesEvent,
  triggerDomain,
  type Workflow,
} from "../workspace";
import { findSamples, libraries, sampleCount, sampleIndex } from "./catalog";
import { sampleCases } from "../sample";
import { noteChecklist } from "../checklist";
import { copySample, type RuleSample } from "./sample";

describe.each(domains)("%s examples", (domain) => {
  it("has a hundred independent choices with stable ranks through search and filtering", async () => {
    const samples = await libraries[domain]();
    expect(sampleCount).toBe(100);
    expect(samples).toHaveLength(100);
    expect(new Set(samples.map((s) => s.name)).size).toBe(100);
    expect(
      new Set(
        samples.map(({ name, example, asArgument, ...rule }) =>
          JSON.stringify(rule),
        ),
      ).size,
    ).toBe(100);
    const entries = sampleIndex(samples);
    const all = findSamples(entries, "All", "");
    expect(all).toHaveLength(100);
    expect(all.map((e) => e.rank)).toEqual(
      Array.from({ length: 100 }, (_, i) => i + 1),
    );
    expect(findSamples(entries, "All", "#1")).toEqual([entries[0]]);
    expect(findSamples(entries, "All", "#100")).toEqual([entries[99]]);
    expect(findSamples(entries, "All", "#101")).toEqual([]);
    expect(
      findSamples(entries, "All", samples[51].name.toUpperCase()).map(
        (e) => e.rank,
      ),
    ).toContain(52);
    const ranks = (key: Parameters<typeof findSamples>[1]) =>
      findSamples(entries, key, "").map((e) => e.rank);
    expect(ranks("Timers")).toEqual(
      entries.filter((e) => e.sample.schedule).map((e) => e.rank),
    );
    expect(ranks("No AI")).toEqual(
      entries
        .filter(
          (e) => !e.sample.prompt && e.sample.trigger !== "tasks.analysis",
        )
        .map((e) => e.rank),
    );
    expect(
      [...ranks("Manual"), ...ranks("Automatic")].sort((a, b) => a - b),
    ).toEqual(all.map((e) => e.rank));
    for (const row of entries) {
      expect(row.sample.example.trim().length).toBeGreaterThan(0);
      expect(triggerDomain(row.sample.trigger)).toBe(domain);
      expect(row.trigger).toBeTruthy();
      expect(row.actions.every(Boolean)).toBe(true);
      if (row.sample.command)
        expect(
          findSamples(entries, "Manual", row.sample.command).map((e) => e.rank),
        ).toContain(row.rank);
    }
  });

  it("produces fresh editable workflows that can coexist with the built-in bindings and timers", async () => {
    const rules: Workflow[] =
      domain === "tasks"
        ? defaultTaskWorkflows()
        : domain === "messages"
          ? [...commandDefaults]
          : [];
    for (const sample of await libraries[domain]()) {
      const draft = copySample(sample, "sandbox");
      const another = copySample(sample, "sandbox");
      const entry = draft.setup ?? draft;
      expect(entry.trigger).toBe(sample.trigger);
      if (sample.trigger === "mail.inbox")
        expect(entry.mailboxId).toBe("sandbox");
      expect(draft.id).not.toBe(another.id);
      expect(draft.actions).toEqual(sample.actions);
      expect(draft.actions[0]).not.toBe(sample.actions[0]);
      expect(draft.actions[0]).not.toBe(another.actions[0]);
      expect(draft.filters).toEqual(sample.filters ?? []);
      expect(draft.filters).not.toBe(another.filters);
      expect(draft).not.toHaveProperty("example");
      expect(draft).not.toHaveProperty("asArgument");
      expect(draft).not.toHaveProperty("rank");
      if (sample.schedule) {
        expect(timersIn([entry])).toEqual([
          { name: sample.name, id: draft.timerId, ...sample.schedule },
        ]);
        expect(draft.timerId).not.toBe(another.timerId);
        expect(draft.trigger).toBe(`${domain}.timer`);
      } else expect(draft.setup).toBeUndefined();
      expect(activationConflict(entry, rules), sample.name).toBe("");
      const saved = workflowValue(prepareRuleSave(draft));
      expect(saved.enabled).toBe(!sample.prompt);
      expect(saved.promptReview?.state).toBe(
        sample.prompt ? "pending" : undefined,
      );
      expect(saved.promptSteps).toBeUndefined();
      if (draft.setup) rules.push(draft.setup);
      rules.push(saved);
      if (entry.command)
        expect(
          activationConflict(another.setup ?? another, rules),
        ).toBeTruthy();
    }
    expect(timerGraphProblem(rules)).toBeUndefined();
    expect(
      saveRuleBook.parse({ domain, enabled: true, revision: "test", rules })
        .rules,
    ).toHaveLength(rules.length);
  });

  it("resolves each example binding to exactly its own rule and keeps the full argument", async () => {
    const samples = await libraries[domain]();
    const rules = samples.map((sample) => {
      const editor = copySample(sample);
      return editor.setup ?? workflowValue(editor);
    });
    for (const [i, rule] of rules.entries()) {
      if (textTrigger(rule.trigger)) {
        const argument = samples[i].asArgument ? samples[i].example : "";
        const text = `${rule.command?.toUpperCase()}   ${argument}`;
        const result = matchTextRule(text, rules);
        expect(result?.rule.id, rule.name).toBe(rule.id);
        expect(result?.argument).toBe(argument);
        expect(matchTextRule(`${rule.command}__not_a_rule`, rules)).toBeNull();
      }
      if (hotkeyTrigger(rule.trigger))
        expect(matchHotkeyRule(rule.command!, rules)?.id).toBe(rule.id);
    }
  });
});

it("accepts each example checklist in both the Notes parser and the rule test screen", async () => {
  const samples = (await libraries.notes()).filter(
    (s) => s.trigger === "notes.checklist",
  );
  expect(samples.length).toBeGreaterThan(0);
  for (const sample of samples) {
    const rule = workflowValue(copySample(sample));
    const item = { id: "test", title: "Work", text: sample.example };
    const parsed = noteChecklist(item.id, item.text);
    expect(parsed, sample.name).toHaveLength(1);
    const preview = sampleCases(rule.trigger, item, [rule]);
    expect(preview).toHaveLength(1);
    expect(preview[0].item.text).toBe(parsed[0].text);
    expect(matchesEvent(rule, rule.trigger, preview[0].item)).toBe(true);
    const checked = { ...item, text: sample.example.replace("- [ ]", "- [x]") };
    expect(noteChecklist(item.id, checked.text)).toEqual([]);
    expect(sampleCases(rule.trigger, checked, [rule])).toEqual([]);
  }
});

it("logs a task deadline only for a deadline event, never a title change with no due date", async () => {
  const deadlineLogs = (await libraries.tasks()).filter(
    (s) => !s.schedule && s.actions.some((a) => a.text?.includes("{start}")),
  );
  expect(deadlineLogs.length).toBeGreaterThan(0);
  const now = Date.parse("2030-02-11T09:00:00Z");
  const start = "2030-02-14T13:00:00.000Z";
  for (const sample of deadlineLogs) {
    const rule = workflowValue(copySample(sample));
    const item = { id: "task", title: sample.example, text: "" };
    expect(matchesEvent(rule, "tasks.changed", item, now), rule.name).toBe(
      false,
    );
    expect(
      matchesEvent(rule, "tasks.scheduled", { ...item, start }, now),
      rule.name,
    ).toBe(true);
    expect(expand(rule.actions[0].text, { ...item, start })).toContain(start);
  }
});

it("uses the selected person's name for a handoff even when the writer gives its output a different heading", async () => {
  const sample = (await libraries.contacts()).find(
    (s) => s.command === "/handoff",
  )!;
  const rule = workflowValue(copySample(sample));
  expect(rule.actions[0].kind).toBe("tasks.create");
  const title = expand(rule.actions[0].title, {
    id: "a",
    sourceTitle: "Alex Kim",
    title: "Project documents",
    text: "Confirm ownership.",
  });
  expect(title).toContain("Alex Kim");
  expect(title).not.toContain("Project documents");
});

it("keeps an alternative event and its own exclusions when searching, editing, and saving an example", () => {
  const sample: RuleSample = {
    name: "Priority work",
    trigger: "tasks.created",
    filters: [{ field: "title", operator: "starts", value: "Urgent" }],
    orTriggers: [
      {
        trigger: "tasks.changed",
        filters: [
          { field: "title", operator: "contains", value: "#asap" },
          {
            field: "title",
            operator: "contains",
            value: "#waiting",
            join: "andNot",
          },
        ],
      },
    ],
    actions: [{ kind: "tasks.urgent" }],
    example: "Urgent delivery",
  };
  const entries = sampleIndex([sample]);
  expect(
    findSamples(entries, "No AI", "deadline changes #asap #waiting"),
  ).toHaveLength(1);
  expect(entries[0].trigger).toContain(" OR ");
  expect(entries[0].filters.join(" ")).toContain("AND NOT");
  const draft = copySample(sample);
  const another = copySample(sample);
  expect(draft.orTriggers).toEqual(sample.orTriggers);
  expect(draft.orTriggers?.[0]).not.toBe(another.orTriggers?.[0]);
  const rule = workflowValue(prepareRuleSave(draft));
  const item = (title: string) => ({ id: "task", title, text: "" });
  for (const [trigger, title, expected] of [
    ["tasks.created", "Urgent delivery", true],
    ["tasks.changed", "Urgent delivery", false],
    ["tasks.created", "Delivery #asap", false],
    ["tasks.changed", "Delivery #asap", true],
    ["tasks.changed", "Delivery #asap #waiting", false],
    ["tasks.created", "Urgent delivery #waiting", true],
    ["tasks.completed", "Delivery #asap", false],
  ] as const) {
    expect(matchesEvent(rule, trigger, item(title)), title).toBe(expected);
  }
});
