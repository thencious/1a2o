import { describe, expect, it } from "vitest";
import { isMissingRuleError } from "./rule-fetch-error";

describe("isMissingRuleError", () => {
  it("returns true for 404 errors", () => {
    expect(isMissingRuleError({ status: 404 })).toBe(true);
  });

  it.each([
    "Automation not found",
    "Rule not found",
  ])("recognizes %s in the API payload", (error) => {
    expect(isMissingRuleError({ info: { error } })).toBe(true);
  });

  it("returns false for other errors", () => {
    expect(
      isMissingRuleError({
        info: { error: "Unauthorized" },
        message: "An error occurred while fetching the data.",
        status: 401,
      }),
    ).toBe(false);
  });

  it("returns false when there is no error", () => {
    expect(isMissingRuleError()).toBe(false);
  });
});
