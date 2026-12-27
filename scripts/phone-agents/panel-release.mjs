import { execFile } from "node:child_process";
import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { activeReleaseDirectory } from "../local-openrouter/release-policy.mjs";
import { vault, directory } from "./storage.mjs";

const root = resolve(import.meta.dirname, "../..");
const hash = (data) => createHash("sha256").update(data).digest("hex");
const blob = "agents-panel.json";
const assetName =
  /^(?:app\.(?:css|js)|notices\.txt|assets\/[\w.+-]+-[A-Z0-9]{8}\.(?:css|js|ttf|woff2?))$/;

// This local signing identity is independent of pairing and cloud credentials.
// Only its verification key goes into the personal Android package.
export async function pinPanelKey(store, destination) {
  let saved = await store.read("panel-key", null);
  if (!saved) {
    const { privateKey } = generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    saved = { pem: privateKey.export({ format: "pem", type: "pkcs8" }) };
    await store.save("panel-key", saved);
  }
  await writeFile(
    resolve(destination, "panel-key.der"),
    createPublicKey(saved.pem).export({ format: "der", type: "spki" }),
  );
}

// The bootstrap HTML, CSP, bridge and native permissions stay inside the APK.
// The web build supplies a closed list from esbuild, never a directory wildcard.
export async function writePanelManifest(dir, paths) {
  const files = {};
  for (const path of [...paths, "notices.txt"].sort()) {
    if (!assetName.test(path))
      throw new Error("Unexpected Agents asset: " + path);
    files[path] = hash(await readFile(resolve(dir, path)));
  }
  if (!files["app.js"] || !files["app.css"])
    throw new Error("Missing Agents editor");
  const manifest = {
    api: 1,
    shell: hash(await readFile(resolve(dir, "index.html"))),
    created: Date.now(),
    id: hash(JSON.stringify(files)),
    files,
  };
  await writeFile(resolve(dir, "revision.json"), JSON.stringify(manifest));
}

export async function signPanel(dir, pem) {
  const manifest = await readFile(resolve(dir, "revision.json"), "utf8");
  const files = {};
  for (const [path, digest] of Object.entries(JSON.parse(manifest).files)) {
    if (!assetName.test(path)) throw new Error("Unexpected panel file.");
    const data = await readFile(resolve(dir, path));
    if (hash(data) !== digest)
      throw new Error("The editor changed while packaging.");
    files[digest] = gzipSync(data, { level: 5 }).toString("base64");
  }
  const signature = sign("sha256", Buffer.from(manifest), pem).toString(
    "base64",
  );
  return { manifest, signature, files };
}

export async function buildPersonalPanel() {
  if (!existsSync(resolve(directory, "panel-key.enc"))) return;
  const store = vault();
  const key = await store.read("panel-key");
  const dir = resolve(directory, "panel-build");
  await promisify(execFile)(
    process.execPath,
    ["apps/web/phone-agents/build.mjs", dir],
    { cwd: root, windowsHide: true, timeout: 180_000 },
  );
  return signPanel(dir, key.pem);
}

export async function stagePanel(candidate, release) {
  if (!release) return;
  await writeFile(
    resolve(root, "apps/web", candidate, blob),
    JSON.stringify(release),
  );
}

export function panelChanges(bundle, { current, have }) {
  if (!bundle) return null;
  const { manifest, signature, files } = bundle;
  const { id, created, shell, api } = JSON.parse(manifest);
  if (
    !current ||
    api !== current.api ||
    shell !== current.shell ||
    id === current.id ||
    created <= current.created
  )
    return null;
  if (!Array.isArray(have)) return { id };
  if (
    have.length > 1800 ||
    have.some((x) => typeof x !== "string" || !/^[a-f0-9]{64}$/.test(x))
  )
    return null;
  const available = new Set(have);
  return {
    manifest,
    signature,
    files: Object.fromEntries(
      Object.entries(files).filter(([key]) => !available.has(key)),
    ),
  };
}

export function activePanel() {
  let last, bundle;
  return async (request) => {
    const release = activeReleaseDirectory(root);
    if (last !== release) {
      const file = resolve(root, "apps/web", release, blob);
      bundle = existsSync(file)
        ? JSON.parse(await readFile(file, "utf8"))
        : null;
      last = release;
    }
    return panelChanges(bundle, request);
  };
}
