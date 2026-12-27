import type { Domain } from "@/utils/automation/workspace";
import { triggersFor } from "@/utils/automation/trigger-logic";
import { libraries } from "@/utils/automation/library/catalog";
import mail from "./mail.json";
import messages from "./messages.json";
import calendars from "./calendars.json";
import tasks from "./tasks.json";
import notes from "./notes.json";
import agents from "./agents.json";
import contacts from "./contacts.json";

type Expectation = {
  name: string;
  except?: string;
  additional?: { trigger: string; example: string; except: string }[];
  includes?: string[];
  checklist?: number;
  interval?: number[];
  redact?: boolean;
};
const checks: Record<Domain, Expectation[]> = {
  all: [
    { name: "Save selection as a note" },
    { name: "Turn a selection into a task" },
    { name: "Summarize a selection", includes: ["Thursday"] },
    { name: "Turn a phrase into a task" },
  ],
  mail,
  messages,
  calendars,
  tasks,
  notes,
  agents,
  contacts,
};

export async function scenarios(domain: Domain) {
  const samples = await libraries[domain]();
  const byName = new Map(checks[domain].map((row) => [row.name, row]));
  if (
    byName.size !== samples.length ||
    checks[domain].length !== samples.length
  )
    throw new Error(`Check the example fixtures for ${domain}.`);
  return samples.flatMap((sample, i) => {
    const check = byName.get(sample.name);
    if (
      !check ||
      (sample.prompt && !check.except && !check.includes?.length) ||
      (sample.filters?.length && !check.except)
    )
      throw new Error(`Missing test case for ${domain} · ${sample.name}`);
    const triggers = triggersFor(sample);
    const primary = {
      domain,
      sample,
      rank: i + 1,
      ...check,
      source: sample.trigger,
    };
    const cases = (check.additional ?? []).map((item, index) => {
      const source = triggers.find((trigger) => trigger === item.trigger);
      if (!source || !item.example || !item.except)
        throw new Error(`Invalid alternate case for ${sample.name}`);
      return {
        ...primary,
        name: `${check.name} · case ${index + 2} (${source})`,
        source,
        sample: { ...sample, example: item.example },
        except: item.except,
      };
    });
    for (const trigger of triggers) {
      if (
        trigger !== sample.trigger &&
        !cases.some((row) => row.source === trigger)
      )
        throw new Error(
          `Missing an event case for ${sample.name} · ${trigger}`,
        );
    }
    return [primary, ...cases];
  });
}

export type Scenario = Awaited<ReturnType<typeof scenarios>>[number];
