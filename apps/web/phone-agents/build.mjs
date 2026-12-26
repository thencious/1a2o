import { build } from "esbuild";
import { readFile, writeFile, copyFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";

const outdir = process.argv[2];
if (!outdir) throw new Error("Supply the generated Android asset directory.");
const { metafile } = await build({
  entryPoints: [resolve(import.meta.dirname, "app.jsx")],
  bundle: true,
  format: "iife",
  minify: true,
  target: "chrome100",
  metafile: true,
  legalComments: "inline",
  outdir,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
await copyFile(
  resolve(import.meta.dirname, "index.html"),
  join(outdir, "index.html"),
);
// Include notices from the exact runtime modules bundled in the APK.
const roots = new Set();
for (const path of Object.keys(metafile.outputs).filter((file) =>
  file.endsWith(".js"),
)) {
  for (const [file, usage] of Object.entries(metafile.outputs[path].inputs)) {
    if (!usage.bytesInOutput || !file.includes("node_modules/")) continue;
    const parts = file.split("node_modules/").at(-1).split("/");
    roots.add(
      file.split("node_modules/").slice(0, -1).join("node_modules/") +
        "node_modules/" +
        parts.slice(0, parts[0].startsWith("@") ? 2 : 1).join("/"),
    );
  }
}
const licenses = [];
for (const root of roots) {
  const dir = resolve(root);
  const file = (await readdir(dir)).find((x) =>
    /^licen[cs]e(\.md|\.txt)?$/i.test(x),
  );
  if (!file) throw new Error(`Missing license for ${dir}`);
  const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
  licenses.push(
    pkg.name +
      " " +
      pkg.version +
      "\n" +
      (await readFile(join(dir, file), "utf8")),
  );
}
await writeFile(join(outdir, "notices.txt"), licenses.sort().join("\n\n"));
