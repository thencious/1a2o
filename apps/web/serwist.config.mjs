// @ts-check
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { serwist } from "@serwist/next/config";

// Use the same asset list as Android. Add these after Next's URL transform,
// which otherwise interprets static .html files as prerendered app routes.
const manifestUrl = "/open-todo-zero/offline-assets.json";
const readAsset = (/** @type {string} */ url) =>
  readFileSync(new URL(`./public${url}`, import.meta.url));
const { assets } = JSON.parse(readAsset(manifestUrl).toString("utf8"));
const workspaces = [manifestUrl, ...assets].map((url) => ({
  url,
  revision: createHash("sha256").update(readAsset(url)).digest("hex"),
}));

// Built by `serwist build` after `next build` (see the build scripts).
// Static assets are precached; app/sw.ts also keeps an offline mailbox shell.
const config = await serwist({
  swSrc: "app/sw.ts",
  swDest: process.env.LOCAL_NEXT_BUILD_DIR
    ? `${process.env.LOCAL_NEXT_BUILD_DIR}/sw.js`
    : "public/sw.js",
  additionalPrecacheEntries: workspaces,
  globIgnores: [
    "public/sw.js",
    "public/sw.js.map",
    "public/open-todo-zero/**",
    // Download screenshots and device-specific launch artwork only on demand.
    "public/images/**",
    "public/splash_screens/**",
  ],
  maximumFileSizeToCacheInBytes: 3 * 1024 * 1024, // 3MB
  // The webpack plugin this replaces never precached prerendered HTML.
  precachePrerendered: false,
});

// The default static-asset extensions omit the search worker's WASM binary.
config.globPatterns = config.globPatterns?.map((pattern) =>
  pattern.replace(/\.\{([^}]+)\}$/u, ".{$1,wasm,woff2}"),
);
export default config;
