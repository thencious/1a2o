import { describe, it, expect } from "vitest";
import { ConditionType } from "@/utils/config";
import { createTestLogger } from "@/__tests__/helpers";
import {
  flattenConditions,
  getConditions,
  setProviderPrompt,
} from "./condition";

describe("flattenConditions", () => {
  const logger = createTestLogger();
  it("edits a provider prompt without losing sender, recipient, subject or body filters", () => {
    const filters = {
      from: "sender@example.org",
      to: "inbox@example.org",
      subject: "Review",
      body: "Budget",
    };
    const source = { ...filters, instructions: "Summarize" };
    const conditions = getConditions(source);
    const changed = setProviderPrompt(conditions, "Classify");
    expect(flattenConditions(changed, logger)).toEqual({
      ...filters,
      instructions: "Classify",
    });
    const onlyFilters = setProviderPrompt(changed, "");
    expect(flattenConditions(onlyFilters, logger)).toEqual(filters);
    expect(
      flattenConditions(
        setProviderPrompt(onlyFilters, source.instructions),
        logger,
      ),
    ).toEqual(source);
    expect(flattenConditions(conditions, logger)).toEqual(source);
  });

  it("should merge multiple static conditions without overwriting with null", () => {
    const conditions = [
      {
        type: ConditionType.STATIC,
        from: "@linkedin.com",
        to: null,
        subject: null,
        body: null,
        instructions: null,
      },
      {
        type: ConditionType.STATIC,
        from: null,
        to: null,
        subject: "message",
        body: null,
        instructions: null,
      },
    ];

    const result = flattenConditions(conditions as any, logger);

    expect(result.from).toBe("@linkedin.com");
    expect(result.subject).toBe("message");
  });

  it("should handle AI conditions", () => {
    const conditions = [
      {
        type: ConditionType.AI,
        instructions: "summarize this",
      },
    ];

    const result = flattenConditions(conditions as any, logger);

    expect(result.instructions).toBe("summarize this");
  });

  it("should handle mixed conditions", () => {
    const conditions = [
      {
        type: ConditionType.STATIC,
        from: "test@example.com",
        to: null,
        subject: null,
        body: null,
        instructions: null,
      },
      {
        type: ConditionType.AI,
        instructions: "process this",
      },
    ];

    const result = flattenConditions(conditions as any, logger);

    expect(result.from).toBe("test@example.com");
    expect(result.instructions).toBe("process this");
  });
});
