import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync, unlinkSync } from "node:fs";
import { resolve, sep } from "node:path";
import {
  activeReleaseDirectory,
  releaseFiles,
  validateReleaseDirectory,
  writeReleaseFile,
} from "./release-policy.mjs";
import { pathToFileURL } from "node:url";

export function compactRelease(
  root,
  directory,
  { optimizeServer = false } = {},
) {
  validateReleaseDirectory(directory);
  const app = realpathSync(resolve(root, "apps/web"));
  const release = resolve(app, directory);
  if (!realpathSync(release).startsWith(app + sep))
    throw new Error("Release escaped app directory");
  for (const name of ["BUILD_ID", "routes-manifest.json"])
    statSync(resolve(release, name));
  let removedBytes = 0,
    removedFiles = 0,
    runtimeBytes = 0;
  let sharedBytes = 0,
    sharedFiles = 0;
  let manifestBytes = 0,
    manifestFiles = 0;
  const routes = resolve(release, "server/app") + sep;
  const chunks = resolve(release, "server/chunks");
  const factories = new Map();
  for (const { name, folder, file, bytes } of releaseFiles(release)) {
    // next start consumes runtime manifests, not deployment file lists or debugger maps.
    if (name.endsWith(".map") || name.endsWith(".nft.json")) {
      unlinkSync(file);
      removedBytes += bytes;
      removedFiles++;
      continue;
    }
    runtimeBytes += bytes;
    if (
      optimizeServer &&
      bytes >= 4096 &&
      file.startsWith(routes) &&
      name.endsWith("_client-reference-manifest.js")
    ) {
      const source = readFileSync(file, "utf8");
      const packed = compactReferenceManifest(source);
      const saved = bytes - Buffer.byteLength(packed);
      if (saved > 0) {
        writeReleaseFile(file, packed);
        manifestFiles++;
        manifestBytes += saved;
        runtimeBytes -= saved;
      }
    }
    if (
      optimizeServer &&
      (folder === chunks || folder.startsWith(chunks + sep)) &&
      bytes >= 4096 &&
      /^[\w-]+\._\.js$/.test(name)
    ) {
      const saved = shareFactoryTable(factories, folder, name);
      if (saved) {
        sharedFiles++;
        sharedBytes += saved;
        runtimeBytes -= saved;
      }
    }
  }
  return {
    removedBytes,
    removedFiles,
    sharedBytes,
    sharedFiles,
    manifestBytes,
    manifestFiles,
    runtimeBytes,
  };
}

// Next evaluates each page's reference manifest as JavaScript. Repeated
// lists of client and SSR dependencies dominate these files. Intern only
// complete, identical path lists and return a fresh array for each reference.
export function compactReferenceManifest(source) {
  if (
    !source.startsWith(
      "globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};",
    )
  )
    return source;
  const lists =
    /\[(?:"(?:server|\/_next\/static|static)\/chunks\/[^"\\\r\n]+",?)+\]/g;
  const seen = new Set();
  const shared = new Map();
  for (const [list] of source.matchAll(lists)) {
    if (list.length < 128 || shared.has(list)) continue;
    if (seen.has(list)) shared.set(list, shared.size);
    else seen.add(list);
  }
  if (!shared.size) return source;
  const script = source.replace(lists, (list) =>
    shared.has(list) ? `c[${shared.get(list)}].slice()` : list,
  );
  return `{const c=[${[...shared.keys()].join(",")}];\n${script}\n}\n`;
}

// Turbopack emits the same CommonJS factory table under many route-specific
// names. The Node loader consumes the array by reference. Keep each path
// resolvable, but parse and store only one copy of each byte-identical table.
// Never transform public assets, other chunk formats, or a running release.
function shareFactoryTable(tables, folder, name) {
  const path = resolve(folder, name);
  const data = readFileSync(path);
  if (
    data.toString("utf8", 0, 16) !== "module.exports=[" ||
    !data
      .toString("utf8", data.length - 5)
      .trimEnd()
      .endsWith("];") ||
    data.includes("__filename") ||
    data.includes("module.filename") ||
    data.includes("import.meta")
  )
    return 0;
  const digest = createHash("sha256").update(data).digest("hex");
  const key = resolve(folder, digest);
  const original = tables.get(key);
  if (!original) {
    tables.set(key, name);
    return 0;
  }
  if (!readFileSync(resolve(folder, original)).equals(data)) return 0;
  const alias = `module.exports=require("./${original}");\n`;
  writeReleaseFile(path, alias);
  return data.length - Buffer.byteLength(alias);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const root = resolve(import.meta.dirname, "../..");
  console.log(
    JSON.stringify(compactRelease(root, activeReleaseDirectory(root))),
  );
}
