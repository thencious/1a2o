import { expect, it } from "vitest";
import { matchingMessageCommands, resolveMessageCommand } from "./commands";
it("offers commands only from the first character and filters command prefixes", () => {
  expect(matchingMessageCommands("/").map((item) => item.command)).toEqual([
    "/add",
    "/invite",
    "/draft",
    "/later",
  ]);
  expect(matchingMessageCommands("/I")[0].command).toBe("/invite");
  for (const text of ["text /", " /", "/add text", "/unknown", ""])
    expect(matchingMessageCommands(text)).toEqual([]);
});

it("accepts optional multiline command arguments only at a command boundary", () => {
  expect(resolveMessageCommand("/draft")).toMatchObject({
    rule: { command: "/draft" },
    argument: "",
  });
  expect(resolveMessageCommand('/LATER "Hi"\nNext line')).toMatchObject({
    rule: { command: "/later" },
    argument: '"Hi"\nNext line',
  });
  expect(resolveMessageCommand("/draft keep it short")).toMatchObject({
    rule: { command: "/draft" },
    argument: "keep it short",
  });
  for (const text of [
    " /later",
    "/drafted",
    "hello /draft",
    "/laterish",
    "/other",
  ])
    expect(resolveMessageCommand(text)).toBeNull();
});

it("describes the actual unit used by a saved command", () => {
  const descriptions = matchingMessageCommands("/").map((m) => m.description);
  expect(descriptions[0]).toContain("100 recent lines");
  expect(descriptions[1]).toContain("50 recent lines");
  expect(descriptions[2]).toContain("50 recent lines");
});
