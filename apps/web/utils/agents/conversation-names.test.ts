import { expect, it } from "vitest";
import { readThreadNames } from "./conversation-index";
import { mkdtemp, writeFile, appendFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

it("uses the latest complete Codex name, sees external changes and only returns requested threads", async () => {
  const dir = await mkdtemp(join(tmpdir(), "agent-index-"));
  const file = join(dir, "session_index.jsonl");
  try {
    const load = () => readThreadNames(["one", "two", ""], file);
    expect(await load()).toEqual({});
    await writeFile(
      file,
      '{"id":"one","thread_name":"Original"}\n{"id":"private","thread_name":"Private"}\n{"id":"one","thread_name":"Updated"}\n{"id":"two",',
    );
    expect(await load()).toEqual({ one: "Updated" });
    await appendFile(
      file,
      '"thread_name":"New"}\n{"id":"one","thread_name":"Renamed"}\n',
    );
    expect(await load()).toEqual({ one: "Renamed", two: "New" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
