import { SHORTCUTS } from "@/lib/shortcuts/registry";
import type { Domain, Trigger, Workflow } from "./workspace";

export const globalSlashCommands = [
  { command: "/summarize", description: "Summarize this item or workspace" },
  { command: "/find", description: "Find something in 1a2o" },
  { command: "/help", description: "Ask what Chat can do here" },
];

const surfaces: Record<string, Domain> = {
  mail: "mail",
  compose: "mail",
  messages: "messages",
  calendars: "calendars",
  todo: "tasks",
  notes: "notes",
  agents: "agents",
  contacts: "contacts",
};
export function ruleDomainAt(path: string): Domain | undefined {
  const page = path.split("/")[2];
  return Object.hasOwn(surfaces, page) ? surfaces[page] : undefined;
}

export function textTrigger(t: Trigger) {
  return t.endsWith(".command");
}
export function hotkeyTrigger(t: Trigger) {
  return t.endsWith(".hotkey");
}
export function boundTrigger(t: Trigger) {
  return textTrigger(t) || hotkeyTrigger(t);
}
export function manualTrigger(t: Trigger) {
  return boundTrigger(t) || t === "agents.run";
}
export function takesArgument(rule: Pick<Workflow, "command" | "arguments">) {
  return rule.arguments ?? /^[!/]/.test(normalizeText(rule.command ?? ""));
}
export function normalizeText(input: string) {
  return input.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

// Compare complete tokens only. Keep the original argument intact, even when the
// trigger has a different length after Unicode normalization.
export function textArgument(trigger: string, input: string, allow = true) {
  const words = normalizeText(trigger).split(" ");
  if (!words[0]) return null;
  const tokens = input.matchAll(/\S+/gu);
  let offset = 0;
  for (const word of words) {
    const token = tokens.next().value;
    if (!token || normalizeText(token[0]) !== word) return null;
    offset = token.index + token[0].length;
  }
  const argument = input.slice(offset).trimStart();
  return argument && !allow ? null : argument;
}
export function canTakeArgument(rule: Workflow) {
  const [action] = rule.actions;
  return (
    rule.actions.length > 1 ||
    (action?.kind !== "contacts.extract" && action?.kind !== "calendars.invite")
  );
}
export function matchTextRule(input: string, rules: Workflow[]) {
  if (!input.trim()) return null;
  for (const rule of rules) {
    if (!textTrigger(rule.trigger) || !rule.command) continue;
    const argument = textArgument(rule.command, input, takesArgument(rule));
    if (argument === null) continue;
    const action = rule.actions[0];
    if (argument && !canTakeArgument(rule)) return null;
    return { rule, action, argument };
  }
  return null;
}

const mods = ["Ctrl", "Alt", "Shift", "Meta"];
const keyNames = [
  "ArrowLeft",
  "ArrowRight",
  "ArrowDown",
  "ArrowUp",
  "Space",
  "Enter",
  "Escape",
  "Tab",
  "Backspace",
  "Delete",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Insert",
];
export function canonicalHotkey(value: string) {
  const parts = value
    .trim()
    .split("+")
    .map((v) => v.trim().toLowerCase());
  const last = parts.pop();
  if (!last) return "";
  const modifiers = mods.filter((mod) => parts.includes(mod.toLowerCase()));
  if (modifiers.length !== parts.length) return "";
  const key =
    keyNames.find((k) => k.toLowerCase() === last) ?? last.toUpperCase();
  if (
    !keyNames.includes(key) &&
    !/^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|[[\]/.,;'\x60=\\-])$/.test(key)
  )
    return "";
  if (!/^F\d+$/.test(key) && !modifiers.some((m) => m !== "Shift")) return "";
  return [...modifiers, key].join("+");
}

export function hotkeyFromEvent(
  e: Pick<
    KeyboardEvent,
    "key" | "ctrlKey" | "altKey" | "metaKey" | "shiftKey" | "code"
  >,
) {
  const key = /^(Key[A-Z]|Digit\d)$/.test(e.code)
    ? e.code.at(-1)
    : ((
        {
          Space: " ",
          Minus: "-",
          Equal: "=",
          BracketLeft: "[",
          BracketRight: "]",
          Slash: "/",
          Backslash: "\\",
          Comma: ",",
          Period: ".",
          Semicolon: ";",
          Quote: "'",
          Backquote: "`",
        } as Record<string, string>
      )[e.code] ?? e.key);
  return canonicalHotkey(
    [
      e.ctrlKey ? "Ctrl" : "",
      e.altKey ? "Alt" : "",
      e.shiftKey ? "Shift" : "",
      e.metaKey ? "Meta" : "",
      key === " " ? "Space" : key,
    ]
      .filter(Boolean)
      .join("+"),
  );
}
export const quickRuleKey = "Ctrl+;";
export function matchHotkeyRule(key: string, rules: Workflow[]) {
  const chord = canonicalHotkey(key);
  if (!chord) return;
  return rules.find(
    (r) =>
      r.enabled &&
      hotkeyTrigger(r.trigger) &&
      r.command &&
      canonicalHotkey(r.command) === chord,
  );
}

function reservedShortcut(key: string, domain: string) {
  if (!key) return "Use Ctrl, Alt or Meta with a key, or a function key.";
  if (key === quickRuleKey) return `The rule launcher already uses ${key}.`;
  for (const binding of SHORTCUTS) {
    if (binding.scope !== "global" && binding.scope !== domain) continue;
    if (
      binding.keys.some((k) =>
        ["Ctrl", "Meta"].some(
          (mod) => canonicalHotkey(k.replace(/^mod\+/, `${mod}+`)) === key,
        ),
      )
    )
      return `${key} is already used by ${binding.label}.`;
  }
  if (
    /^(Ctrl|Meta)\+(?:B|I|U|A|C|D|F|G|H|J|L|N|O|P|R|S|T|V|W|X|Y|Z|Enter|Tab|Space|Backspace|Delete|[0-9=.-]|Arrow\w+|Home|End|\/)$/.test(
      key,
    ) ||
    /^(Ctrl|Meta)\+Shift\+(?:A|B|C|D|F|I|J|K|N|O|P|R|S|T|V|W|Z|Tab|Enter|Escape|Delete|Arrow\w+|Home|End|Space)$/.test(
      key,
    ) ||
    /^(?:Alt\+(?:F4|Tab|Escape|Space|Enter|Arrow\w+|D|F|Home)|Ctrl\+Alt\+Delete|Ctrl\+Escape|F[1356]|F1[0-2]|Shift\+F10|Meta\+(?:L|E)|Ctrl\+F[45])$/.test(
      key,
    )
  )
    return `${key} is reserved by the app, editor or browser.`;
  return "";
}
export function activationConflict(rule: Workflow, rules: Workflow[]) {
  if (!boundTrigger(rule.trigger)) return "";
  const raw = rule.command?.trim() ?? "";
  const chord = hotkeyTrigger(rule.trigger);
  const trigger = normalizeText(chord ? canonicalHotkey(raw) || raw : raw);
  if (!trigger) return chord ? "Record a hotkey." : "Enter a text trigger.";
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(raw) || !trigger.replace(/\p{Cf}/gu, ""))
    return "Use visible text on one line.";
  if (chord) {
    const issue = reservedShortcut(
      canonicalHotkey(raw),
      rule.trigger.split(".")[0],
    );
    if (issue) return issue;
  } else {
    if (trigger === "/" || trigger.startsWith("/ "))
      return "The AI command menu already uses /. Add text after the slash.";
    for (const { command, description } of globalSlashCommands) {
      if (textArgument(command, raw) !== null)
        return `${command} is already used by Chat. ${description}.`;
    }
  }
  for (const r of rules) {
    if (
      r.id === rule.id ||
      !r.command ||
      !boundTrigger(r.trigger) ||
      r.trigger.split(".")[0] !== rule.trigger.split(".")[0]
    )
      continue;
    const other = normalizeText(
      hotkeyTrigger(r.trigger) ? canonicalHotkey(r.command) : r.command,
    );
    if (
      trigger === other ||
      (!chord &&
        textTrigger(r.trigger) &&
        ((takesArgument(r) && trigger.startsWith(`${other} `)) ||
          (takesArgument(rule) && other.startsWith(`${trigger} `))))
    )
      return (
        "Conflicts with “" +
        r.name +
        "” (" +
        r.command +
        "). Choose a different trigger."
      );
  }
  return "";
}
