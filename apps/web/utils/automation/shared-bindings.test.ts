import { describe, expect, it } from "vitest";
import {
  actionProblem,
  allDefaults,
  commandDefaults,
  workflowSchema,
  type Workflow,
} from "./workspace";
import {
  activationConflict,
  matchTypedAutomation,
  manualTrigger,
} from "./activation";
import {
  matchingMessageCommands,
  resolveMessageCommand,
} from "@/utils/messages/commands";

const named = (command: string, args: boolean): Workflow => ({
  ...commandDefaults[2],
  id: "custom",
  name: "Group reply",
  trigger: "all.command",
  command,
  arguments: args,
});
describe("shared command resolution", () => {
  it.each([
    ["/", undefined, undefined],
    ["/i", "all.slash", "i"],
    ["/invite", "messages.command", ""],
    ["/invite   ", "messages.command", ""],
    ["/invite more", "all.slash", "invite more"],
    ["/add new", "all.slash", "add new"],
    ["/draft", "messages.command", ""],
    ["/draft short / friendly", "messages.command", "short / friendly"],
    ["/LATER hello\nMonday", "messages.command", "hello\nMonday"],
    ["/drafted", "all.slash", "drafted"],
    ["/follow   up", "all.command", ""],
    ["/follow up here", "all.slash", "follow up here"],
    ["welcome /invite", undefined, undefined],
    ["", undefined, undefined],
  ])("decides only from the complete input %j", (text, trigger, argument) => {
    const rules = [
      ...commandDefaults,
      named("/follow up", false),
      ...allDefaults,
    ];
    const match = resolveMessageCommand(text!, rules);
    expect(match?.rule.trigger).toBe(trigger);
    expect(match?.argument).toBe(argument);
  });
  it("does not run the fallback on plain text, on a disabled match, or after its removal", () => {
    const disabled = { ...named("/local", true), enabled: false };
    expect(matchTypedAutomation("hello", allDefaults)).toBeNull();
    expect(
      matchTypedAutomation("/local", [disabled, ...allDefaults])?.rule,
    ).toBe(disabled);
    expect(matchTypedAutomation("/request", [])).toBeNull();
  });
  it("offers global multi-word phrases, never inserts a suggestion as an argument, and preserves local priority", () => {
    const rules = [
      ...commandDefaults,
      named("/follow up", false),
      named("/draft", true),
      ...allDefaults,
    ];
    expect(
      matchingMessageCommands("/follow u", rules).map((row) => row.command),
    ).toEqual(["/follow up"]);
    expect(matchingMessageCommands("/follow up text", rules)).toHaveLength(0);
    expect(matchingMessageCommands("/draft", rules)).toHaveLength(1);
    expect(resolveMessageCommand("/draft now", rules)?.rule.trigger).toBe(
      "messages.command",
    );
    expect(
      resolveMessageCommand("/follow up now", [
        named("/follow up", true),
        ...allDefaults,
      ])?.argument,
    ).toBe("now");
  });
  it("allows just one catch-all and keeps selection triggers manual", () => {
    const fallback = allDefaults.find((r) => r.trigger === "all.slash")!;
    expect(
      activationConflict({ ...fallback, id: "second" }, [fallback]),
    ).toBeTruthy();
    for (const r of allDefaults) {
      expect(workflowSchema.parse(r).trigger).toBe(r.trigger);
      expect(manualTrigger(r.trigger)).toBe(true);
    }
    expect(manualTrigger("messages.highlight")).toBe(true);
  });
  it("requires a destination outside Messages, actual content and explicit permission for a direct send", () => {
    const action = { kind: "messages.send" as const, text: "{text}" };
    expect(actionProblem(action, "messages")).toBeTruthy();
    expect(actionProblem({ ...action, approved: true }, "all")).toBeTruthy();
    expect(
      actionProblem({ ...action, approved: true, text: "" }, "messages"),
    ).toBeTruthy();
    expect(
      actionProblem({ ...action, approved: true, target: "known" }, "notes"),
    ).toBeUndefined();
    expect(
      actionProblem({ ...action, approved: true }, "messages"),
    ).toBeUndefined();
  });
});
