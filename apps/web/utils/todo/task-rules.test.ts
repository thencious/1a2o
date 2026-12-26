import { expect, it } from "vitest";
import { legacyTaskRules } from "@/utils/automation/legacy-task-rules.fixture";
import { taskWorkflows } from "@/utils/automation/upgrade";
import { defaultTaskPreferences, taskPolicy, taskRuleList } from "./task-rules";
it("compiles saved rules into the real calendar, urgency, analysis and reminder settings", () => {
  const rules = legacyTaskRules();
  rules.find((rule) => rule.action === "tomorrow")!.value = 4;
  rules.find((rule) => rule.action === "urgent")!.value = 6;
  rules.find((rule) => rule.action === "remind")!.value = 15;
  rules.find((rule) => rule.action === "all_day")!.enabled = false;
  rules.find((rule) => rule.action === "analyze")!.enabled = false;
  const policy = taskPolicy(rules);
  expect(policy).toMatchObject({
    lateNightHour: 4,
  });
  const workflows = taskWorkflows(rules);
  expect(workflows.find((r) => r.id === "analyze")?.enabled).toBe(false);
  expect(workflows.find((r) => r.id === "all-day")?.enabled).toBe(false);
  expect(workflows.find((r) => r.id === "timed")?.enabled).toBe(true);
  expect(
    workflows.find((r) => r.id === "timer-remind")?.actions[0].timer?.offset,
  ).toBe(-15);
  expect(
    workflows.find((r) => r.id === "timer-urgent")?.actions[0].timer?.offset,
  ).toBe(-360);
  expect(policy.aiInstructions).toContain("04:00");
  rules.unshift({
    id: "custom",
    name: "Custom time policy",
    condition: "Use the sender's timezone for calendar scheduling.",
    action: "instruction",
    enabled: true,
    value: 0,
  });
  expect(taskPolicy(rules).aiInstructions.startsWith(rules[0].condition)).toBe(
    true,
  );
});
it("rejects hidden actions and validates editable cutoff values", () => {
  const rules = defaultTaskPreferences();
  expect(taskRuleList.safeParse(rules).success).toBe(true);
  expect(taskRuleList.safeParse(legacyTaskRules()).success).toBe(false);
  rules.find((rule) => rule.action === "tomorrow")!.value = 24;
  expect(taskRuleList.safeParse(rules).success).toBe(false);
});
