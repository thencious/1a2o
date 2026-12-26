import { z } from "zod";
import { triggerExpression, triggerGroups, triggersFor } from "./trigger-logic";
import { dependsOnMissing } from "./operation-input";
import type { Domain, RuleAction, RuleEvent, Workflow } from "./workspace";

export function runsLate(action: RuleAction) {
  return action.runLate === true;
}

// Keep the original indexes for result references, reservations and retries.
export function availableActionIndices(
  rule: Pick<Workflow, "actions">,
  available: (action: RuleAction) => boolean,
) {
  const allowed = new Set<number>();
  const omitted = new Set<number>();
  for (const [index, action] of rule.actions.entries()) {
    if (
      !available(action) ||
      (omitted.size && dependsOnMissing(action, index, omitted))
    )
      omitted.add(index);
    else allowed.add(index);
  }
  return allowed;
}

export const timerId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
export const timerSpec = z
  .object({
    id: timerId,
    name: z.string().trim().min(1, "Name the timer.").max(100),
    anchor: z.enum(["now", "start", "end"]),
    offset: z.number().finite().min(-604_800).max(604_800),
    estimate: z.boolean().optional(),
    late: z.enum(["skip", "now"]).optional(),
  })
  .strict();
export type TimerSpec = z.infer<typeof timerSpec>;
export type Schedule = Omit<TimerSpec, "id" | "name">;

export function timerAt(
  spec: Schedule,
  item: Pick<RuleEvent, "start" | "end" | "estimatedSeconds">,
  now: number,
) {
  const anchor =
    spec.anchor === "now" ? now : Date.parse(item[spec.anchor] ?? "");
  const estimate = spec.estimate
    ? Math.max(0, Number(item.estimatedSeconds) || 0) * 1000
    : 0;
  const at = new Date(anchor + spec.offset * 60_000 - estimate).getTime();
  return Number.isFinite(at) ? at : null;
}

// Use the same late-arrival policy in the editor preview, queue and revalidation.
// Once armed, timers keep their original due time even if the worker wakes late.
export function timerPlan(
  spec: Schedule,
  item: Pick<RuleEvent, "start" | "end" | "estimatedSeconds">,
  now: number,
) {
  const at = timerAt(spec, item, now);
  if (at === null) return { status: "missing" as const };
  if (at < now && spec.late === "skip") return { status: "late" as const };
  return { status: "set" as const, at: Math.max(now, at) };
}

export function timerProblem(timer: TimerSpec | undefined, source: Domain) {
  if (!timer?.name.trim()) return "Name the timer.";
  if (timer.anchor === "now" && timer.offset <= 0)
    return "Choose a delay greater than zero.";
  if (timer.anchor === "end" && source !== "calendars")
    return "Only calendar events have an end time.";
  if (timer.anchor === "start" && source !== "tasks" && source !== "calendars")
    return "Choose a delay from now for this tab.";
  if (timer.estimate && (source !== "tasks" || timer.anchor !== "start"))
    return "Work estimates apply to task deadlines.";
}

export function timerDescription(timer: TimerSpec, source?: Domain) {
  const { anchor, offset, estimate } = timer;
  const time =
    anchor === "now"
      ? "now"
      : anchor === "end"
        ? "event end"
        : source === "calendars"
          ? "event start"
          : "deadline";
  const minutes = Math.abs(offset);
  const delta =
    minutes % 1440 === 0
      ? `${minutes / 1440} d`
      : minutes % 60 === 0
        ? `${minutes / 60} h`
        : `${minutes} min`;
  return [
    time,
    estimate && "− work estimate",
    offset !== 0 && `${offset > 0 ? "+" : "−"} ${delta}`,
  ]
    .filter(Boolean)
    .join(" ");
}

export function timersIn(rules: Pick<Workflow, "actions">[]) {
  return rules.flatMap((rule) =>
    rule.actions.flatMap((a) =>
      a.kind === "general.timer" && a.timer ? [a.timer] : [],
    ),
  );
}

export function timerGraphProblem(rules: Workflow[], extra: RuleAction[] = []) {
  const timers = timersIn([...rules, { actions: extra }]);
  const names = new Set<string>();
  const parents = new Map<string, string | undefined>();
  for (const timer of timers) {
    const name = timer.name.trim().normalize("NFKC").toLowerCase();
    if (names.has(name))
      return `Another timer is already named “${timer.name}”. Choose a different name.`;
    names.add(name);
    if (parents.has(timer.id)) return "Each timer needs a unique ID.";
    parents.set(timer.id, undefined);
  }
  for (const rule of rules) {
    if (!rule.timerId) continue;
    if (!parents.has(rule.timerId))
      return `“${rule.name}” needs a timer. Choose a different trigger or remove that automation first.`;
    for (const timer of timersIn([rule])) parents.set(timer.id, rule.timerId);
  }
  for (const timer of timers) {
    const visited = new Set<string>();
    for (let id: string | undefined = timer.id; id; id = parents.get(id)) {
      if (visited.has(id))
        return "A timer cannot trigger itself, even through another timer.";
      visited.add(id);
    }
  }
}

export function timerPair(
  original: Workflow,
  schedule: Schedule,
  id = `timer-${original.id}`.slice(0, 100),
  name = original.name,
): [Workflow, Workflow] {
  const domain = original.trigger.split(".")[0] as Domain;
  const timer: TimerSpec = { id, name, ...schedule };
  // A timer has no information about which source fired it. Evaluate
  // event-specific conditions before arming it, keeping ordinary shared
  // filters on the listener so they can check the item at firing time.
  const scoped =
    triggersFor(original).length > 1 ||
    original.trigger === "mail.inbox" ||
    triggerGroups(original).some((g) => g.includePast);
  const setter: Workflow = {
    id,
    name: `Set ${name} timer`.slice(0, 100),
    enabled: original.enabled,
    trigger: original.trigger,
    ...(scoped && original.orTriggers && { orTriggers: original.orTriggers }),
    ...(original.command && { command: original.command }),
    ...(original.arguments !== undefined && { arguments: original.arguments }),
    ...(original.mailboxId && { mailboxId: original.mailboxId }),
    ...(original.includePast && { includePast: true }),
    filters: scoped ? original.filters : [],
    actions: [{ kind: "general.timer", timer }],
  };
  const {
    command,
    arguments: args,
    orTriggers,
    mailboxId,
    includePast,
    ...body
  } = original;
  const listener: Workflow = {
    ...body,
    ...triggerExpression(
      (scoped ? [{ filters: [] }] : triggerGroups(original)).map(
        ({ filters }) => ({ trigger: `${domain}.timer`, filters }),
      ),
    ),
    timerId: id,
  };
  return [setter, listener];
}
