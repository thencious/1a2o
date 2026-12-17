import { describe, expect, it } from "vitest";
import { isMetadataCoverageComplete } from "./coverage";

describe("isMetadataCoverageComplete", () => {
  it("requires at least one complete coverage row", () => {
    expect(isMetadataCoverageComplete([])).toBe(false);
    expect(
      isMetadataCoverageComplete([
        {
          accountId: "acc-1",
          scopeId: "primary",
          metadata: "partial",
          content: "partial",
          indexedContent: "partial",
          lastCompletedSyncAtMs: null,
        },
      ]),
    ).toBe(false);
    expect(
      isMetadataCoverageComplete([
        {
          accountId: "acc-1",
          scopeId: "primary",
          metadata: "complete",
          content: "partial",
          indexedContent: "partial",
          lastCompletedSyncAtMs: 1,
        },
      ]),
    ).toBe(true);
  });
});

it("requires completed metadata for every mailbox scope", () => {
  const primary = {
    accountId: "acc-1",
    scopeId: "primary",
    metadata: "complete",
    content: "partial",
    indexedContent: "partial",
    lastCompletedSyncAtMs: 1,
  } as const;
  expect(
    isMetadataCoverageComplete([
      primary,
      { ...primary, scopeId: "secondary", metadata: "partial" },
    ]),
  ).toBe(false);
  expect(
    isMetadataCoverageComplete([primary, { ...primary, scopeId: "secondary" }]),
  ).toBe(true);
});
