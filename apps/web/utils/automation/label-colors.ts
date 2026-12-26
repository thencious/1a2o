import type { LabelColorChange } from "@/utils/actions/workspace-rules.validation";
import { isLabelAction, labelKey, type LabelDomain } from "./rule-labels";
import type { RuleAction, Workflow } from "./workspace";

export const labelTones = {
  blue: "ui-tone-blue",
  green: "ui-tone-green",
  purple: "ui-tone-purple",
  orange: "ui-tone-orange",
  red: "ui-tone-red",
  gray: "ui-tone-gray",
  cyan: "ui-tone-cyan",
  yellow: "ui-tone-yellow",
} as const;
export type LabelTone = keyof typeof labelTones;
export const CHIP_COLORS = Object.keys(labelTones) as LabelTone[];
export type LabelColor = LabelTone | `#${string}`;
export type LabelColors = Partial<Record<string, LabelColor>>;
export type LabelEdits = Partial<Record<string, LabelColor | null>>;

const defaults: Record<LabelDomain, ReadonlyMap<string, LabelTone>> = {
  mail: new Map<string, LabelTone>([
    ["marketing", "gray"],
    ["to reply", "red"],
    ["notification", "green"],
    ["receipt", "orange"],
    ["cold email", "blue"],
    ["newsletter", "purple"],
    ["actioned", "orange"],
    ["awaiting reply", "cyan"],
    ["calendar", "yellow"],
    ["customer feedback", "purple"],
  ]),
  messages: new Map<string, LabelTone>([
    ["business", "blue"],
    ["casual", "green"],
    ["notification", "gray"],
    ["other", "gray"],
  ]),
  calendars: new Map(),
};

// Identity follows the label's destination, never the rule's trigger, group,
// order or spelling. A shared Mail label has one color across inboxes.
export function labelColorId(domain: LabelDomain, name: string) {
  return `${domain}:${labelKey(name)}`;
}

export function labelDestination(action: Pick<RuleAction, "kind">) {
  if (!isLabelAction(action)) return;
  return action.kind.split(".")[0] as LabelDomain;
}

export function builtInTone(domain: LabelDomain, name: string) {
  return defaults[domain].get(labelKey(name));
}

export function chipColorForLabel(
  name: string,
  domain: LabelDomain = "mail",
): LabelTone {
  const standard = builtInTone(domain, name);
  if (standard) return standard;
  if (domain !== "mail") return "gray";
  const key = labelKey(name);
  let hash = 5381;
  for (let index = 0; index < key.length; index++)
    hash = (hash * 33 + key.charCodeAt(index)) % 0xff_ff_ff;
  return CHIP_COLORS[hash % CHIP_COLORS.length];
}

// The editor seeds each slot once. Typing a name, switching tabs or opening
// another rule must not reroll a label that already has a color.
export function randomLabelTone() {
  return CHIP_COLORS[Math.floor(Math.random() * CHIP_COLORS.length)];
}

export function planLabelColors(
  actions: RuleAction[],
  rules: Pick<Workflow, "actions">[],
  saved: LabelColors,
  edits: LabelEdits,
  seeds: readonly LabelTone[],
) {
  const existing = new Set<string>();
  for (const rule of rules)
    for (const action of rule.actions) {
      const domain = labelDestination(action);
      if (domain && action.label)
        existing.add(labelColorId(domain, action.label));
    }
  const preview: LabelColors = {};
  const automatic = new Set<string>();
  const updates: LabelColorChange[] = [];
  for (const [index, action] of actions.entries()) {
    const domain = labelDestination(action);
    const name = action.label?.trim();
    if (!domain || !name) continue;
    const id = labelColorId(domain, name);
    if (Object.hasOwn(preview, id)) continue;
    const initial =
      edits[id] === undefined &&
      !saved[id] &&
      !existing.has(id) &&
      !builtInTone(domain, name);
    const edit = edits[id];
    const color =
      edit === undefined
        ? (saved[id] ?? (initial ? seeds[index] : null))
        : edit;
    if (initial) automatic.add(id);
    preview[id] = color ?? undefined;
    if (color !== (saved[id] ?? null))
      updates.push({ domain, name, color, ...(initial && { initial: true }) });
  }
  return { preview, automatic, updates };
}

export function mergeLabelColors(
  saved: LabelColors,
  changes: LabelColorChange[],
) {
  const next = { ...saved };
  for (const { domain, name, color, initial } of changes) {
    const id = labelColorId(domain, name);
    if (initial && next[id]) continue;
    if (color === null) delete next[id];
    else next[id] = color;
  }
  return next;
}
