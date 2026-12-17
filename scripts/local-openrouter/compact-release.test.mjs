import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import {
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  compactRelease,
  compactReferenceManifest,
} from "./compact-release.mjs";

test("a packed route produces the same manifest with independent ordered lists in Next's script context", () => {
  const chunks = Array.from(
    { length: 45 },
    (_, i) => `server/chunks/ssr/[group]_${i}._.js`,
  );
  const browser = chunks.map((x) =>
    x.replace("server/chunks", "/_next/static/chunks"),
  );
  const route = "/(app)/[account]/inbox";
  const data = {
    clientModules: {
      a: { chunks: browser },
      b: { chunks: browser },
      c: { chunks: browser.slice(1) },
      name: { chunks: [], name: JSON.stringify(browser) },
    },
    ssrModuleMapping: { 1: { "*": { chunks } }, 2: { "*": { chunks } } },
  };
  const source =
    "globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};" +
    "\n" +
    "globalThis.__RSC_MANIFEST[" +
    JSON.stringify(route) +
    "] = " +
    JSON.stringify(data) +
    ";\n";
  const packed = compactReferenceManifest(source);
  assert.ok(packed.length < source.length * 0.8);
  const context = { __RSC_MANIFEST: { "/other": "preserved" } };
  runInNewContext(packed, context);
  runInNewContext(packed, context);
  assert.equal(context.__RSC_MANIFEST["/other"], "preserved");
  const copy = context.__RSC_MANIFEST[route];
  assert.equal(JSON.stringify(copy), JSON.stringify(data));
  assert.notEqual(copy.clientModules.a.chunks, copy.clientModules.b.chunks);
  assert.notEqual(
    copy.ssrModuleMapping[1]["*"].chunks,
    copy.ssrModuleMapping[2]["*"].chunks,
  );
  assert.equal(compactReferenceManifest(packed), packed);
  assert.equal(
    compactReferenceManifest(`globalThis.other=${JSON.stringify(data)}`),
    `globalThis.other=${JSON.stringify(data)}`,
  );
});

test("compact runtime preserves application code and manifests, removes only debug/deployment artifacts", () => {
  const root = mkdtempSync(resolve(tmpdir(), "zenro-package-"));
  const release = resolve(root, "apps/web/.next-releases/test");
  mkdirSync(resolve(release, "server/chunks"), { recursive: true });
  const files = {
    BUILD_ID: "test",
    "routes-manifest.json": "{}",
    "server/chunks/app.js": "code",
    "server/chunks/app.js.map": "debug",
    "server/app.js.nft.json": "trace",
    "server/reference-manifest.json": "runtime",
  };
  try {
    for (const [name, text] of Object.entries(files))
      writeFileSync(resolve(release, name), text);
    const result = compactRelease(root, ".next-releases/test");
    assert.equal(result.removedBytes, 10);
    assert.equal(result.removedFiles, 2);
    for (const name of Object.keys(files))
      assert.equal(
        existsSync(resolve(release, name)),
        !name.endsWith(".map") && !name.endsWith(".nft.json"),
      );
    assert.equal(compactRelease(root, ".next-releases/test").removedFiles, 0);
    assert.throws(() => compactRelease(root, "../../outside"));
  } finally {
    // Only this test's freshly created directory can be removed.
    assert.ok(
      root.startsWith(`${resolve(tmpdir())}\\`) ||
        root.startsWith(`${resolve(tmpdir())}/`),
    );
    rmSync(root, { recursive: true, force: true });
  }
});

test("the package shares identical server factories only within their original directory", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "1a2o-factories-"));
  const app = resolve(root, "apps/web/.next-releases/test");
  const chunks = resolve(app, "server/chunks");
  mkdirSync(resolve(chunks, "ssr"), { recursive: true });
  mkdirSync(resolve(app, "static/chunks"), { recursive: true });
  t.after(() => {
    assert.equal(root, resolve(tmpdir(), root.split(/[\\/]/).pop()));
    rmSync(root, { recursive: true, force: true });
  });
  writeFileSync(resolve(app, "BUILD_ID"), "id");
  writeFileSync(resolve(app, "routes-manifest.json"), "{}");
  const require = createRequire(resolve(app, "probe.js"));
  const code = `module.exports=[1,()=>"${"x".repeat(4096)}"];`;
  const files = [
    "_a._.js",
    "_b._.js",
    "_c._.js",
    "ssr/_d._.js",
    "../../static/chunks/_e._.js",
  ];
  for (const file of files) writeFileSync(resolve(chunks, file), code);
  writeFileSync(resolve(chunks, "_different._.js"), code.replace("1,", "2,"));
  const byName = code.replace('=>"', '=>__filename+"');
  for (const file of ["_name1._.js", "_name2._.js"])
    writeFileSync(resolve(chunks, file), byName);

  const result = compactRelease(root, ".next-releases/test", {
    optimizeServer: true,
  });
  assert.equal(result.sharedFiles, 2);
  assert.ok(result.sharedBytes > 8000);
  const loaded = files.map((file) => require(resolve(chunks, file)));
  assert.equal(loaded[0][1](), "x".repeat(4096));
  for (const index of [1, 2]) assert.equal(loaded[0], loaded[index]);
  for (const index of [3, 4]) assert.notEqual(loaded[0], loaded[index]);
  assert.equal(require(resolve(chunks, "_different._.js"))[0], 2);
  assert.equal(readFileSync(resolve(chunks, "_name2._.js"), "utf8"), byName);
  assert.equal(
    compactRelease(root, ".next-releases/test", { optimizeServer: true })
      .sharedFiles,
    0,
  );
});
