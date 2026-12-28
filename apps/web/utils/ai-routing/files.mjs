import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { atomicWrite, readJson, withFileLock } from "../storage/files.mjs";

export async function storedRoute(root, userId, action) {
  const directory = routesDirectory(root, userId);
  const routes = await readJson(resolve(directory, "routes.json"), {});
  // A reset also masks any older per-action file.
  if (Object.hasOwn(routes, action)) return routes[action] ?? undefined;
  const legacy = await readJson(resolve(directory, `${hash(action)}.json`));
  return legacy?.provider === "default" ? undefined : (legacy ?? undefined);
}

export async function updateStoredRoutes(root, userId, updates) {
  const file = resolve(routesDirectory(root, userId), "routes.json");
  await withFileLock(file, async () => {
    const current = await readJson(file, {});
    await atomicWrite(file, JSON.stringify({ ...current, ...updates }));
  });
}

function routesDirectory(root, userId) {
  return resolve(root, ".context/ai-routes", hash(userId));
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}
