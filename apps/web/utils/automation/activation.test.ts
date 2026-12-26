import { describe, expect, it } from "vitest";
import {
  commandDefaults,
  newAction,
  saveWorkflows,
  type Workflow,
  automaticRule,
} from "./workspace";
import {
  activationConflict,
  matchTextRule,
  matchHotkeyRule,
  hotkeyFromEvent,
  textArgument,
  ruleDomainAt,
} from "./activation";
import {
  resolveMessageCommand,
  matchingMessageCommands,
} from "@/utils/messages/commands";

const typed = (command: string, id = "test"): Workflow => ({
  ...commandDefaults[2],
  id,
  command,
  name: "Personal reply",
});
const shortcut: Workflow = {
  ...typed("Ctrl+Alt+J", "key"),
  trigger: "messages.hotkey",
};
const settings = (rules: Workflow[]) =>
  saveWorkflows.safeParse({
    revision: "initial",
    domain: "messages",
    enabled: true,
    rules,
  });
describe("typed rules", () => {
  it("supports symbols, whitespace, non-Latin text and inline arguments", () => {
    const rule = typed("!! 下次 开会");
    expect(
      resolveMessageCommand("!! 下次 开会 reschedule\nnext week", [rule]),
    ).toMatchObject({ rule, argument: "reschedule\nnext week" });
    expect(matchTextRule("!!   下次 开会", [rule])?.rule.id).toBe(rule.id);
    expect(textArgument("/Later", '/LATER\n  "Message"')).toBe('"Message"');
    expect(textArgument("🔥", "🔥")).toBe("");
    expect(textArgument("!", "!!")).toBeNull();
    expect(textArgument("c++", "c++")).toBe("");
    expect(textArgument("Résumé", "Re\u0301sume\u0301")).toBe("");
  });
  it("does not turn partial, pasted, or ordinary messages into commands", () => {
    const rule = typed("take a note");
    expect(matchTextRule("Take a notebook", [rule])).toBeNull();
    expect(matchTextRule("please take a note", [rule])).toBeNull();
    expect(matchTextRule("take a note about lunch", [rule])).toBeNull();
    expect(
      matchTextRule("take a note about lunch", [{ ...rule, arguments: true }])
        ?.argument,
    ).toBe("about lunch");
    expect(matchingMessageCommands("ta", [rule])).toEqual([]);
    expect(resolveMessageCommand("/add extra")).toBeNull();
    expect(
      matchingMessageCommands("/", [...commandDefaults, shortcut, rule]),
    ).toHaveLength(4);
  });
  it("does not let a literal, a global AI command, or a word prefix steal a binding", () => {
    for (const command of [
      "/",
      "／",

      "/Add",
      "/draft short",
      "\n",
      "bad\nline",
      "/ test",
    ]) {
      expect(
        settings([...commandDefaults, typed(command)]).success,
        command,
      ).toBe(false);
    }
    for (const name of ["/HELP", "/find name", "/summarize"])
      expect(settings([...commandDefaults, typed(name)]).success).toBe(true);
    expect(settings([...commandDefaults, typed("/additional")]).success).toBe(
      true,
    );
    expect(settings([typed("sème"), typed("SE\u0300ME", "two")]).success).toBe(
      false,
    );
    expect(
      settings([typed("one two"), { ...typed("one", "two"), arguments: true }])
        .success,
    ).toBe(false);
    expect(settings([typed("one two"), typed("one", "two")]).success).toBe(
      true,
    );
    expect(activationConflict(typed("/Add"), commandDefaults)).toContain(
      commandDefaults[0].name,
    );
  });
});
describe("keyboard rules", () => {
  it("records and resolves a stable modifier order but never treats hotkey names as typed commands", () => {
    expect(
      hotkeyFromEvent({
        ctrlKey: true,
        altKey: true,
        shiftKey: false,
        metaKey: false,
        key: "j",
        code: "KeyJ",
      }),
    ).toBe("Ctrl+Alt+J");
    expect(matchHotkeyRule("alt+ctrl+j", [shortcut])?.id).toBe("key");
    expect(
      matchHotkeyRule("ctrl+alt+j", [{ ...shortcut, enabled: false }]),
    ).toBeUndefined();
    expect(
      settings([shortcut, { ...shortcut, command: "alt+CTRL+j", id: "second" }])
        .success,
    ).toBe(false);
    expect(matchTextRule(shortcut.command!, [shortcut])).toBeNull();
    expect(automaticRule(shortcut)).toBe(false);
  });
  it("checks application, editor, browser and native domain shortcuts on the server", () => {
    for (const command of [
      "Ctrl+K",
      "CTRL+V",
      "ctrl+shift+arrowup",
      "Alt+F4",
      "F5",
      "Ctrl+;",
      "Tab",
      "ArrowDown",
      "Meta+R",
      "Ctrl+ctrl+x",
      "a+b",
      "Ctrl+",
    ]) {
      expect(settings([{ ...shortcut, command }]).success, command).toBe(false);
    }
    expect(
      activationConflict(
        { ...shortcut, trigger: "mail.hotkey", command: "Ctrl+Shift+H" },
        [],
      ),
    ).toMatch(/Remind me/i);
    expect(settings([shortcut]).success).toBe(true);
  });
  it("uses the current workspace, including the two task views, without leaking bindings into Tools", () => {
    expect(ruleDomainAt("/account/mail/abc")).toBe("mail");
    expect(ruleDomainAt("/account/automation")).toBeUndefined();
    expect(ruleDomainAt("/account/todo")).toBe("tasks");
    expect(ruleDomainAt("/account/notes")).toBe("notes");
  });
  it("keeps manual triggers out of the observer and enforces the domain and action contract", () => {
    for (const domain of [
      "notes",
      "mail",
      "tasks",
      "calendars",
      "contacts",
      "messages",
      "agents",
    ] as const) {
      for (const suffix of ["command", "hotkey"] as const) {
        const rule: Workflow = {
          id: "my-rule",
          name: "My rule",
          enabled: true,
          trigger: `${domain}.${suffix}`,
          command: suffix === "command" ? "📩" : "Ctrl+Alt+J",
          filters: [],
          actions: [newAction("notes.create")],
        };
        expect(
          saveWorkflows.safeParse({
            rules: [rule],
            enabled: true,
            revision: "0",
            domain,
          }).success,
        ).toBe(true);
        expect(automaticRule(rule)).toBe(false);
        expect(
          saveWorkflows.safeParse({
            rules: [{ ...rule, actions: [newAction("calendars.invite")] }],
            enabled: true,
            revision: "0",
            domain,
          }).success,
        ).toBe(domain === "messages");
      }
    }
  });
});
