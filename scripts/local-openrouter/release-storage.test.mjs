import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { releaseFiles } from "./release-policy.mjs";
import { inheritClientAssets, pruneReleases } from "./release-storage.mjs";

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "1a2o-releases-")));
  const app = join(root, "apps/web");
  mkdirSync(join(root, ".context"));
  t.after(() => {
    assert.equal(root, realpathSync(root));
    rmSync(root, { recursive: true, force: true });
  });
  function release(id) {
    const directory = `.next-releases/170000000000${id}-12345678`;
    const dir = resolve(app, directory);
    mkdirSync(join(dir, "static/chunks"), { recursive: true });
    mkdirSync(join(dir, "server"));
    writeFileSync(join(dir, "BUILD_ID"), `build${id}`);
    writeFileSync(
      join(dir, "required-server-files.json"),
      JSON.stringify({ config: { distDir: ".next-candidate" } }),
    );
    writeFileSync(join(dir, "routes-manifest.json"), "{}");
    writeFileSync(
      join(dir, "sw.js"),
      `[{url:"/_next/static/chunks/${id}.js"}]`,
    );
    writeFileSync(join(dir, "static/chunks", `${id}.js`), `ui-${id}`);
    return { dir, directory };
  }
  function select(which, item) {
    writeFileSync(
      join(root, ".context", `${which}-web-build.json`),
      JSON.stringify({ directory: item.directory }),
    );
  }
  return { root, app, release, select };
}

test("the compatibility window covers one generation, not its ancestors", (t) => {
  const { release } = fixture(t);
  const a = release(1),
    b = release(2),
    c = release(3);
  writeFileSync(join(a.dir, "static/chunks/ancient.js"), "expired");
  writeFileSync(
    join(a.dir, "static/chunks/2.js"),
    "never overwrite the candidate",
  );
  inheritClientAssets(a.dir, b.dir);
  assert.equal(readFileSync(join(b.dir, "static/chunks/1.js"), "utf8"), "ui-1");
  assert.equal(readFileSync(join(b.dir, "static/chunks/2.js"), "utf8"), "ui-2");
  assert.ok(!existsSync(join(b.dir, "static/chunks/ancient.js")));
  inheritClientAssets(b.dir, c.dir);
  assert.ok(!existsSync(join(c.dir, "static/chunks/1.js")));
  assert.equal(readFileSync(join(c.dir, "static/chunks/2.js"), "utf8"), "ui-2");
  assert.equal(
    statSync(join(b.dir, "static/chunks/2.js")).ino,
    statSync(join(c.dir, "static/chunks/2.js")).ino,
  );
});

test("the first upgrade carries a legacy build's own referenced fonts and bootstrap route scripts", (t) => {
  const { release } = fixture(t);
  const a = release(1),
    b = release(2);
  mkdirSync(join(a.dir, "static/media"));
  writeFileSync(join(a.dir, "static/media/font.woff2"), "font");
  writeFileSync(join(a.dir, "static/media/unused.woff2"), "unreferenced");
  writeFileSync(
    join(a.dir, "static/chunks/page.css"),
    "@font-face{src:url(../media/font.woff2)}",
  );
  writeFileSync(join(a.dir, "static/chunks/lazy.js"), "chunk");
  writeFileSync(
    join(a.dir, "build-manifest.json"),
    JSON.stringify({ rootMainFiles: ["static/chunks/lazy.js"] }),
  );
  writeFileSync(
    join(a.dir, "sw.js"),
    '[{url:"/_next/static/chunks/page.css"}]',
  );
  inheritClientAssets(a.dir, b.dir);
  assert.equal(
    readFileSync(join(b.dir, "static/chunks/lazy.js"), "utf8"),
    "chunk",
  );
  assert.equal(
    readFileSync(join(b.dir, "static/media/font.woff2"), "utf8"),
    "font",
  );
  assert.ok(!existsSync(join(b.dir, "static/media/unused.woff2")));
});

test("a prior release cannot link a private file or follow a junction into static assets", (t) => {
  const { root, release } = fixture(t);
  const a = release(1),
    b = release(2);
  const outside = join(root, "private");
  mkdirSync(outside);
  writeFileSync(join(outside, "hidden.js"), "secret");
  symlinkSync(outside, join(a.dir, "static/media"), "junction");
  writeFileSync(
    join(a.dir, "sw.js"),
    '[{url:"/_next/static/media/hidden.js"},{url:"/_next/static/../BUILD_ID"}]',
  );
  inheritClientAssets(a.dir, b.dir);
  assert.ok(!existsSync(join(b.dir, "static/media/hidden.js")));
  assert.equal(readFileSync(join(b.dir, "BUILD_ID"), "utf8"), "build2");
});

test("only older generated builds retire, including safe unlink of Next package junctions", async (t) => {
  const { root, app, release, select } = fixture(t);
  const obsolete = release(1),
    fallback = release(2),
    foreign = release(3),
    active = release(4),
    pending = release(5);
  select("active", active);
  select("previous", fallback);
  writeFileSync(join(foreign.dir, "required-server-files.json"), "{}");
  const outside = join(root, "shared");
  mkdirSync(outside);
  writeFileSync(join(outside, "keep"), "owned by pnpm");
  mkdirSync(join(obsolete.dir, "node_modules"));
  symlinkSync(outside, join(obsolete.dir, "node_modules/module"), "junction");
  const link = join(app, ".next-releases/1700000000000-12345678");
  symlinkSync(foreign.dir, link, "junction");
  const result = await pruneReleases(root);
  assert.equal(result.removed, 1);
  assert.ok(!existsSync(obsolete.dir));
  for (const path of [
    fallback.dir,
    foreign.dir,
    active.dir,
    pending.dir,
    link,
    join(outside, "keep"),
  ])
    assert.ok(existsSync(path));
  assert.equal((await pruneReleases(root)).removed, 0);
});

test("without a valid active build there is no automatic cleanup", async (t) => {
  const { root, release, select } = fixture(t);
  const a = release(1),
    b = release(2);
  assert.equal((await pruneReleases(root)).removed, 0);
  select("active", b);
  writeFileSync(join(b.dir, "required-server-files.json"), "{}");
  assert.equal((await pruneReleases(root)).removed, 0);
  assert.ok(existsSync(a.dir));
});

test("the runtime report and browser inventory never descend into external packages", (t) => {
  const { root, release } = fixture(t);
  const previous = release(1);
  const next = release(2);
  const shared = join(root, "external");
  mkdirSync(shared);
  writeFileSync(join(shared, "other.js"), "separate package");
  symlinkSync(shared, join(next.dir, "node_modules"), "junction");
  symlinkSync(shared, join(next.dir, "static/media"), "junction");
  const names = Array.from(releaseFiles(next.dir), (file) => file.name);
  assert.ok(names.includes("2.js"));
  assert.ok(!names.includes("other.js"));
  assert.throws(
    () => Array.from(releaseFiles(join(next.dir, "node_modules"))),
    /Invalid release/,
  );
  const inventory = inheritClientAssets(previous.dir, next.dir);
  assert.equal(inventory.current, 1);
  assert.deepEqual(
    JSON.parse(readFileSync(join(next.dir, "client-assets.json"), "utf8")),
    ["chunks/2.js"],
  );
});
