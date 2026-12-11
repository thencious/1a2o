import { expect, it } from "vitest";
import { matchingMessageCommands, parseDraftOrLater } from "./commands";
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
  expect(parseDraftOrLater("/draft")).toEqual({
    command: "draft",
    argument: "",
  });
  expect(parseDraftOrLater('/LATER "Hi"\nNext line')).toEqual({
    command: "later",
    argument: '"Hi"\nNext line',
  });
  expect(parseDraftOrLater("/draft keep it short")).toEqual({
    command: "draft",
    argument: "keep it short",
  });
  for (const text of [
    " /later",
    "/drafted",
    "hello /draft",
    "/laterish",
    "/other",
  ])
    expect(parseDraftOrLater(text)).toBeNull();
});
