import { describe, expect, it } from "vitest";
import { getLlmsTxt, getHomepageMarkdown } from "./content";

const branding = { brandName: "Example", supportEmail: "", selfHosted: true };

describe("public workspace discovery", () => {
  it("only advertises active interfaces on the configured origin", () => {
    for (const mcpServerAvailable of [false, true]) {
      for (const externalApiEnabled of [false, true]) {
        const body = getLlmsTxt("https://workspace.example/", branding, {
          mcpServerAvailable,
          externalApiEnabled,
        });
        expect(body.includes("https://workspace.example/mcp")).toBe(
          mcpServerAvailable,
        );
        expect(body.includes("https://workspace.example/openapi.json")).toBe(
          externalApiEnabled,
        );
      }
    }
  });

  it("describes the local workspace without listing a subscription or a different source repository", () => {
    const body = getHomepageMarkdown("https://workspace.example", branding);
    expect(body).toContain("# Example");
    expect(body).toContain("https://github.com/thencious/1a2o");
    expect(body).toContain("offline edits");
    expect(body).not.toContain("per user per month");
    expect(body).not.toContain("mailto:");
  });
});
