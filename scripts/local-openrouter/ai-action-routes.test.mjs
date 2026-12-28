import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { storedRoute, updateStoredRoutes } from "../../apps/web/utils/ai-routing/files.mjs";

test("section and individual updates share one store and preserve legacy choices and other users", async () => {
  const root = await mkdtemp(join(tmpdir(), "1a2o-routes-"));
  const hash = (text) => createHash("sha256").update(text).digest("hex");
  const directory = join(root, ".context", "ai-routes", hash("user"));
  try {
    await mkdir(directory, { recursive: true });
    const legacy = { provider: "openrouter", model: "example/legacy:free" };
    await writeFile(join(directory, hash("mail") + ".json"), JSON.stringify(legacy));
    await writeFile(join(directory, hash("task") + ".json"), JSON.stringify(legacy));
    const bulk = { provider: "chatgpt", model: "example" };
    const free = { provider: "free" };
    await Promise.all([
      updateStoredRoutes(root, "user", { task: bulk, note: bulk }),
      updateStoredRoutes(root, "user", { summary: free }),
      updateStoredRoutes(root, "other", { task: free }),
    ]);
    assert.deepEqual(await storedRoute(root, "user", "task"), bulk);
    assert.deepEqual(await storedRoute(root, "user", "note"), bulk);
    assert.deepEqual(await storedRoute(root, "user", "mail"), legacy);
    assert.deepEqual(await storedRoute(root, "user", "summary"), free);
    assert.deepEqual(await storedRoute(root, "other", "task"), free);

    await updateStoredRoutes(root, "user", { note: free });
    assert.deepEqual(await storedRoute(root, "user", "task"), bulk);
    assert.deepEqual(await storedRoute(root, "user", "note"), free);
    await updateStoredRoutes(root, "user", { task: null });
    assert.equal(await storedRoute(root, "user", "task"), undefined);
    assert.deepEqual(await storedRoute(root, "user", "note"), free);
    assert.deepEqual(await storedRoute(root, "other", "task"), free);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
