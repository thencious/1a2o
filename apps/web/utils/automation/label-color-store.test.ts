import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { labelColorChanges } from "@/utils/actions/workspace-rules.validation";
import { readLabelColors, saveLabelColors } from "./label-color-store";
import { labelColorId } from "./label-colors";

const fixture = vi.hoisted(() => ({ root: "" }));
vi.mock("server-only", () => ({}));
vi.mock("@/utils/local-workspace", () => ({
  localWorkspaceRoot: () => fixture.root,
}));
vi.mock("@/env", async (importOriginal) => {
  const source = await importOriginal<typeof import("@/env")>();
  return {
    ...source,
    env: {
      ...source.env,
      EMAIL_ENCRYPT_SECRET: "test-secret-for-label-colors-only",
      EMAIL_ENCRYPT_SALT: "label-test-salt",
    },
  };
});

beforeEach(async () => {
  fixture.root = await mkdtemp(join(tmpdir(), "label-colors-test-"));
});
afterEach(async () => {
  await rm(fixture.root, { force: true, recursive: true });
});

it("retains simultaneous edits and never carries a label color into a different user", async () => {
  const owner = "fixture";
  const first = { domain: "mail", name: "Project", color: "#a836ec" } as const;
  await Promise.all([
    saveLabelColors(owner, [first]),
    saveLabelColors(owner, [
      { domain: "messages", name: "Project", color: "orange" },
    ]),
  ]);
  await saveLabelColors(owner, [
    { ...first, name: " project ", color: "blue", initial: true },
  ]);
  expect(await readLabelColors(owner)).toEqual({
    [labelColorId("mail", "project")]: "#a836ec",
    [labelColorId("messages", "project")]: "orange",
  });
  expect(await readLabelColors("another-user")).toEqual({});
  await saveLabelColors(owner, [{ ...first, color: null }]);
  expect(await readLabelColors(owner)).toEqual({
    [labelColorId("messages", "Project")]: "orange",
  });
});

it("accepts only color values that can be displayed as a preset or opaque custom swatch", () => {
  const parse = (color: unknown) =>
    labelColorChanges.safeParse([
      { domain: "calendars", name: "Planning", color },
    ]).success;
  for (const invalid of [
    "#ffff",
    "#ff1234f",
    "url(image)",
    "var(--ui-text)",
    42,
    ["red"],
    "__proto__",
  ])
    expect(parse(invalid)).toBe(false);
  for (const valid of ["#AEff10", "blue", "gray"])
    expect(parse(valid)).toBe(true);
});
