import { expand, type RuleAction, type RuleEvent } from "./workspace";
import type { TaskRule } from "@/utils/todo/task-rules";
import { isTaskPreference, type taskOverrides } from "@/utils/todo/task-rules";
import { taskPolicyKey } from "./action-catalog";
import type { z } from "zod";

type Options = z.infer<typeof taskOverrides>;

export function analysisOption(
  id: string,
  name: string,
  kind: TaskRule["action"],
  action: RuleAction,
  item: RuleEvent,
): TaskRule {
  return {
    id,
    name,
    enabled: true,
    action: kind,
    condition: expand(action.text, item),
    value: action.value ?? 0,
  };
}

// These actions build a fresh in-memory policy for one generation. A
// targeted option is a durable edit instead and keeps the event identity.
export function contributesToAnalysis(action: RuleAction) {
  const kind = taskPolicyKey(action.kind);
  return !action.target && !!kind && isTaskPreference({ action: kind });
}

// A step targeting an existing task can save a per-task override and use it
// for its own explicit writing prompt without changing the account defaults.
export function scopedOptions(
  current: Options | undefined,
  action?: RuleAction,
): Options {
  const options = { ...current };
  switch (action?.kind) {
    case "tasks.estimate":
      options.estimateWork = true;
      break;
    case "tasks.tomorrow":
      options.lateNightHour = action.value;
      break;
    case "tasks.instruction":
      options.instruction = action.text?.trim();
      break;
    case "tasks.manual":
      options.manualOverrides = true;
      break;
  }
  return options;
}
