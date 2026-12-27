import { eventTitle, visibleGroups } from "../mail-triggers";
import { manualTrigger, normalizeText } from "../activation";
import { actionSummary } from "../rule-editor";
import { timerDescription } from "../timers";
import {
  describeConditions,
  triggers,
  triggerDomain,
  type Domain,
} from "../workspace";
import type { RuleSample } from "./sample";
import { examples } from "../examples";

// Loading a tab never imports the other six libraries.
export const sampleCount = 100;
export const libraries = {
  all: async (): Promise<RuleSample[]> =>
    examples.all.map((sample) => ({
      ...sample,
      example: "Send the revised launch plan to Avery by Thursday.",
      asArgument: !!sample.arguments,
    })),
  mail: () => import("./mail").then((module) => module.mail),
  messages: () => import("./messages").then((module) => module.messages),
  calendars: () => import("./calendars").then((module) => module.calendars),
  tasks: () => import("./tasks").then((module) => module.tasks),
  notes: () => import("./notes").then((module) => module.notes),
  agents: () => import("./agents").then((module) => module.agents),
  contacts: () => import("./contacts").then((module) => module.contacts),
} satisfies Record<Domain, () => Promise<RuleSample[]>>;

export const sampleFilters = [
  "All",
  "Automatic",
  "Manual",
  "Timers",
  "No AI",
] as const;
export type SampleFilter = (typeof sampleFilters)[number];

export function sampleIndex(samples: RuleSample[]) {
  return samples.map((sample, index) => {
    const rank = index + 1;
    const domain = triggerDomain(sample.trigger);
    const groups = visibleGroups({
      ...sample,
      filters: sample.filters ?? [],
    }).map((group) => ({
      trigger: group.trigger,
      label:
        sample.command ??
        eventTitle(group.trigger, sample.trigger === "mail.inbox") ??
        triggers[group.trigger],
      conditions: describeConditions(group),
    }));
    const trigger = groups.map((group) => group.label).join(" OR ");
    const filters = groups.map((group) => group.conditions).filter(Boolean);
    const timer =
      sample.schedule &&
      timerDescription(
        { id: "", name: sample.name, ...sample.schedule },
        domain,
      );
    const actions = sample.actions.map((a) => actionSummary(a, domain));
    const search = normalizeText(
      [
        `#${rank}`,
        sample.name,
        trigger,
        triggers[sample.trigger],
        ...filters,
        timer,
        sample.prompt,
        ...actions,
        ...sample.actions.flatMap((a) => [a.title, a.text]),
        sample.example,
      ].join(" "),
    );
    return { sample, rank, groups, trigger, timer, filters, actions, search };
  });
}
export type SampleEntry = ReturnType<typeof sampleIndex>[number];

export function findSamples(
  entries: SampleEntry[],
  filter: SampleFilter,
  query: string,
) {
  const terms = normalizeText(query).split(" ").filter(Boolean);
  return entries.filter(({ sample, search, rank, groups }) => {
    const manual = manualTrigger(sample.trigger);
    if (
      (filter === "Automatic" && manual) ||
      (filter === "Manual" && !manual) ||
      (filter === "Timers" && !sample.schedule) ||
      (filter === "No AI" &&
        (sample.prompt ||
          groups.some((group) => group.trigger === "tasks.analysis") ||
          sample.actions.some((a) => a.transform)))
    )
      return false;
    return terms.every((term) =>
      /^#\d+$/.test(term) ? term === `#${rank}` : search.includes(term),
    );
  });
}
