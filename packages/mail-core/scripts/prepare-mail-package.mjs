import { copyFile, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rewriteRelativeImports } from "./rewrite-relative-imports.mjs";

export async function prepareMailPackage(packageUrl, sourceRoot) {
  const directory = fileURLToPath(packageUrl);
  const output = resolve(directory, "dist");
  const manifest = JSON.parse(
    await readFile(resolve(directory, "package.json"), "utf8"),
  );
  const {
    name,
    version,
    description,
    homepage,
    bugs,
    repository,
    type,
    sideEffects,
    peerDependencies,
  } = manifest;
  const entries = Object.entries(manifest.exports).map(([entry, source]) => {
    const inSource = typeof source === "string" && source.startsWith("./src/");
    const inFixtures =
      sourceRoot === "." &&
      typeof source === "string" &&
      source.startsWith("./test-support/");
    if (!inSource && !inFixtures)
      throw new Error(`Unsupported package export: ${entry}`);
    const base = (
      sourceRoot === "src" ? source.slice("./src/".length) : source.slice(2)
    ).replace(/\.tsx?$/u, "");
    return [
      entry,
      {
        types: `./${base}.d.ts`,
        import: `./${base}.js`,
        default: `./${base}.js`,
      },
    ];
  });
  const dependencies =
    manifest.dependencies &&
    Object.fromEntries(
      Object.entries(manifest.dependencies).map(([id, range]) => [
        id,
        range.startsWith("workspace:") ? version : range,
      ]),
    );
  const published = {
    name,
    version,
    description,
    homepage,
    bugs,
    repository,
    license: "SEE LICENSE IN LICENSE",
    type,
    sideEffects,
    exports: Object.fromEntries(entries),
    dependencies,
    peerDependencies,
    publishConfig: { access: "public" },
  };
  await rewriteRelativeImports(output);
  await Promise.all([
    copyFile(resolve(directory, "README.md"), resolve(output, "README.md")),
    copyFile(resolve(directory, "../../LICENSE"), resolve(output, "LICENSE")),
    writeFile(
      resolve(output, "package.json"),
      JSON.stringify(published, null, 2) + "\n",
    ),
  ]);
}
