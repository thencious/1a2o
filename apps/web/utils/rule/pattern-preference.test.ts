import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  senderLearningEnabled,
  saveSenderLearning,
  shouldApplySenderPattern,
} from "./pattern-preference";

let root: string;
vi.mock("server-only", () => ({}));
vi.mock("@/utils/local-workspace", () => ({ localWorkspaceRoot: () => root }));
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "sender-learning-test-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it("pauses learned matches across the owner's inboxes without discarding corrections or changing another user", async () => {
  expect(await senderLearningEnabled("owner")).toBe(true);
  await saveSenderLearning("owner", false);
  vi.resetModules();
  const { senderLearningEnabled: reload } = await import(
    "./pattern-preference"
  );
  const enabled = await reload("owner");
  expect(enabled).toBe(false);
  expect(await reload("other")).toBe(true);
  expect(
    shouldApplySenderPattern({ source: "AI", exclude: false }, enabled),
  ).toBe(false);
  expect(
    shouldApplySenderPattern({ source: "USER", exclude: true }, enabled),
  ).toBe(true);
  expect(
    shouldApplySenderPattern(
      { source: "LABEL_REMOVED", exclude: true },
      enabled,
    ),
  ).toBe(true);
  await saveSenderLearning("owner", true);
  expect(
    shouldApplySenderPattern(
      { source: "AI", exclude: false },
      await reload("owner"),
    ),
  ).toBe(true);
});
