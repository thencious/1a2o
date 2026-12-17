import { expect, it, vi } from "vitest";
import config from "./serwist.config.mjs";

vi.mock("@serwist/next/config", () => ({
  serwist: async (options: object) => ({
    ...options,
    globPatterns: ["custom-output/static/**/*.{js,css,json}", "public/**/*"],
  }),
}));

it("includes emitted WASM in the production precache without losing custom output paths or existing asset types", () => {
  expect(config.globPatterns).toEqual([
    "custom-output/static/**/*.{js,css,json,wasm,woff2}",
    "public/**/*",
  ]);
});

it("precaches the same Task and Note documents as Android at their exact public paths", () => {
  const entries = config.additionalPrecacheEntries ?? [];
  const urls = entries.map((entry) =>
    typeof entry === "string" ? entry : entry.url,
  );
  expect(urls).toContain("/open-todo-zero/offline.html");
  expect(urls).toContain("/open-todo-zero/index.html");
  expect(urls).toContain("/open-todo-zero/notes.html");
  expect(urls).toContain("/open-todo-zero/vendor/obsidian-editor.js");
  expect(new Set(urls).size).toBe(urls.length);
  expect(config.globIgnores).toContain("public/open-todo-zero/**");
  for (const entry of entries) {
    expect(entry).toMatchObject({
      revision: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  }
});
