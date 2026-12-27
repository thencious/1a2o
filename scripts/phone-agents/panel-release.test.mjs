import assert from "node:assert/strict";
import { test } from "node:test";
import { createPublicKey, verify } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { gunzipSync } from "node:zlib";
import {
  panelChanges,
  pinPanelKey,
  signPanel,
  writePanelManifest,
} from "./panel-release.mjs";

test("desktop builds pin an independent key and offer only changes from a newer, compatible panel", async (t) => {
  const dir = await mkdtemp(resolve(tmpdir(), "onea2o-panel-"));
  t.after(async () => {
    if (dir.startsWith(resolve(tmpdir(), "onea2o-panel-")))
      await rm(dir, { recursive: true, force: true });
  });
  const values = new Map();
  const store = {
    read: async (name) => values.get(name),
    save: async (name, value) => values.set(name, value),
  };
  await pinPanelKey(store, dir);
  const key = await readFile(resolve(dir, "panel-key.der"));
  await pinPanelKey(store, dir);
  assert.deepEqual(key, await readFile(resolve(dir, "panel-key.der")));
  const publicKey = createPublicKey({ key, format: "der", type: "spki" });
  const { pem } = values.get("panel-key");
  await mkdir(resolve(dir, "assets"));
  const paths = ["app.js", "app.css", "assets/main-12345678.js"];
  for (const path of [...paths, "index.html", "notices.txt"])
    await writeFile(resolve(dir, path), path);
  await writePanelManifest(dir, paths);
  const bundle = await signPanel(dir, pem);
  const authenticated = (text) =>
    verify(
      "sha256",
      Buffer.from(text),
      publicKey,
      Buffer.from(bundle.signature, "base64"),
    );
  assert.ok(authenticated(bundle.manifest));
  assert.ok(!authenticated(bundle.manifest + " "));
  const { id, created, api, shell, files } = JSON.parse(bundle.manifest);
  assert.equal(JSON.stringify(bundle).includes("PRIVATE KEY"), false);
  const current = { id: "old", created: created - 1, api, shell };
  const have = Object.values(files).filter((x) => x !== files["app.js"]);
  assert.deepEqual(panelChanges(bundle, { current }), { id });
  const delta = panelChanges(bundle, { current, have });
  assert.deepEqual(Object.keys(delta.files), [files["app.js"]]);
  assert.equal(
    gunzipSync(Buffer.from(delta.files[files["app.js"]], "base64")).toString(),
    "app.js",
  );
  for (const changes of [
    { id },
    { api: 2 },
    { shell: "changed" },
    { created },
  ]) {
    assert.equal(
      panelChanges(bundle, { current: { ...current, ...changes }, have }),
      null,
    );
  }
  assert.equal(panelChanges(bundle, { current, have: ["../../.env"] }), null);
  await writeFile(resolve(dir, "app.css"), "different");
  await assert.rejects(signPanel(dir, pem), /changed/);
  await assert.rejects(writePanelManifest(dir, ["../file"]), /Unexpected/);
});
