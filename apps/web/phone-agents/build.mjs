import { build } from "esbuild";
import {
  readFile,
  writeFile,
  copyFile,
  readdir,
  unlink,
} from "node:fs/promises";
import { resolve, join, relative } from "node:path";
import { writePanelManifest } from "../../../scripts/phone-agents/panel-release.mjs";
import postcss from "postcss";
import tailwind from "tailwindcss";
import config from "../tailwind.config.js";

if (!process.argv[2])
  throw new Error("Supply the generated Android asset directory.");
const outdir = resolve(process.argv[2]);
const web = resolve(import.meta.dirname, "..");
process.chdir(web);
const platform = resolve(import.meta.dirname, "platform.jsx");
const shared = {
  name: "android-shell",
  setup(builder) {
    // Streamdown uses Shiki's JS engine. Don't also package the default
    // Oniguruma WebAssembly fallback on Android.
    // Keep the importer directory out of the virtual module ID. Otherwise
    // esbuild reports it as a package path when collecting license notices.
    builder.onResolve({ filter: /^shiki$/ }, ({ path, resolveDir }) => ({
      path,
      namespace: "android-shiki",
      pluginData: { resolveDir },
    }));
    builder.onLoad(
      { filter: /.*/, namespace: "android-shiki" },
      ({ pluginData }) => ({
        resolveDir: pluginData.resolveDir,
        loader: "js",
        contents: `
        import {createBundledHighlighter} from "shiki/core";
        import {bundledLanguages} from "shiki/langs";
        import {bundledThemes} from "shiki/themes";
        import {createJavaScriptRegexEngine} from "shiki/engine/javascript";
        export {bundledLanguages,bundledLanguagesInfo} from "shiki/langs";
        export const createHighlighter=createBundledHighlighter({
          langs:bundledLanguages, themes:bundledThemes,
          engine:()=>createJavaScriptRegexEngine({forgiving:true}),
        });
      `,
      }),
    );
    builder.onResolve(
      { filter: /^(shiki\/wasm|@shikijs\/engine-oniguruma)/ },
      () => ({
        errors: [{ text: "Android requires Shiki's JavaScript engine." }],
      }),
    );
    builder.onResolve({ filter: /^\.\/agent-command$/ }, () => ({
      path: resolve(import.meta.dirname, "backend.mjs"),
    }));
    builder.onResolve(
      {
        filter:
          /^(next\/dynamic|next-themes|\.\/AgentTerminal|\.\/rule-draft-source|@\/components\/(Toast|voice\/VoiceInput|workspace\/WorkspaceAlerts)|@\/hooks\/useWorkspaceViewDefaults)$/,
      },
      () => ({ path: platform }),
    );
    builder.onResolve({ filter: /^\/open-todo-zero\// }, (args) => ({
      path: resolve(web, "public", args.path.slice(1)),
    }));
    builder.onLoad(
      { filter: /[\\/]styles[\\/]globals\.css$/ },
      async ({ path }) => {
        const css = await readFile(path, "utf8");
        const result = await postcss([
          tailwind({
            ...config,
            content: [
              "./app/**/agents/**/*.{ts,tsx}",
              "./components/ui/**/*.{ts,tsx}",
              "./components/{agents,workspace}/**/*.{ts,tsx}",
              "./components/{ImageViewer,FileDropHint,RuleDraftStrip}.tsx",
              "../../packages/mail-ui/src/ScrollPreload.tsx",
              "./phone-agents/*.{jsx,html}",
              "./node_modules/streamdown/dist/**/*.js",
            ],
          }),
        ]).process(css, { from: path });
        return {
          contents: result.css,
          loader: "css",
          resolveDir: resolve(web, "styles"),
        };
      },
    );
  },
};
const { metafile } = await build({
  absWorkingDir: web,
  entryPoints: [resolve(import.meta.dirname, "app.jsx")],
  bundle: true,
  format: "esm",
  splitting: true,
  chunkNames: "assets/[name]-[hash]",
  assetNames: "assets/[name]-[hash]",
  minify: true,
  target: "chrome100",
  metafile: true,
  legalComments: "inline",
  outdir,
  jsx: "automatic",
  plugins: [shared],
  loader: { ".woff2": "file", ".woff": "file", ".ttf": "file" },
  tsconfig: resolve(web, "tsconfig.json"),
  logLimit: 10,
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
const used = new Set(
  Object.keys(metafile.outputs).map((path) => resolve(web, path)),
);
// Only remove obsolete generated chunks in the same output directory.
const assetDir = join(outdir, "assets");
for (const file of await readdir(assetDir)) {
  if (
    /^[\w.+-]+-[A-Z0-9]{8}\.(css|js|woff2?|ttf)$/.test(file) &&
    !used.has(join(assetDir, file))
  )
    await unlink(join(assetDir, file));
}
const licenses = [
  await readFile(
    resolve(web, "public/open-todo-zero/Inter-LICENSE.txt"),
    "utf8",
  ),
];
// Some packages publish the MIT declaration but omit the text from npm.
const mit = await readFile(
  resolve(web, "node_modules/@radix-ui/react-popover/LICENSE"),
  "utf8",
);
const copyright = {
  "react-resizable-panels": "2018 Brian Vaughn",
  "react-remove-scroll-bar": "2025 Anton Korzunov <thekashey@gmail.com>",
};
const missing = [];
for (const root of roots) {
  const dir = resolve(root);
  const files = await readdir(dir);
  const file = files.find((x) => /^licen[cs]e(?:-mit)?(\.md|\.txt)?$/i.test(x));
  const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
  const readme = files.find((f) => /^readme\.md$/i.test(f));
  let notice = file
    ? await readFile(join(dir, file), "utf8")
    : readme
      ? (await readFile(join(dir, readme), "utf8")).match(
          /^#+ licen[cs]e\s+[\s\S]*?permission is hereby granted[\s\S]*/im,
        )?.[0]
      : undefined;
  if (!notice && pkg.license === "MIT") {
    if (pkg.name.startsWith("@radix-ui/")) notice = mit;
    else if (copyright[pkg.name])
      notice = mit.replace("2022 WorkOS", copyright[pkg.name]);
  }
  if (!notice) {
    missing.push(pkg.name + "@" + pkg.version);
    continue;
  }
  licenses.push(pkg.name + " " + pkg.version + "\n" + notice);
}
if (missing.length)
  throw new Error("Missing license notices for " + missing.join(", "));
await writeFile(
  join(outdir, "notices.txt"),
  [...new Set(licenses)].sort().join("\n\n"),
);
await writePanelManifest(
  outdir,
  [...used].map((file) => relative(outdir, file).replaceAll("\\", "/")),
);
