import { spawn } from "node:child_process";
import {
  existsSync,
  readFileSync,
  mkdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
const paths = {
  chrome: "Google/Chrome/Application/chrome.exe",
  msedge: "Microsoft/Edge/Application/msedge.exe",
};
function preferenceFile() {
  return join(
    /* turbopackIgnore: true */ process.env.LOCALAPPDATA,
    "1a2o",
    "browser.txt",
  );
}
export function browserExecutable(browser) {
  if (process.platform !== "win32" || !Object.hasOwn(paths, browser)) return;
  return [
    process.env.ProgramFiles,
    process.env["ProgramFiles(x86)"],
    process.env.LOCALAPPDATA,
  ]
    .filter(Boolean)
    .map((root) => join(/* turbopackIgnore: true */ root, paths[browser]))
    .find((path) => existsSync(path));
}
export function selectedBrowser() {
  let saved;
  try {
    saved = readFileSync(preferenceFile(), "utf8").trim();
  } catch {}
  return [saved, "chrome", "msedge"].find((browser) =>
    browserExecutable(browser),
  );
}
export function saveBrowser(browser) {
  if (!browserExecutable(browser)) throw new Error("Browser is unavailable");
  const file = preferenceFile(),
    temp = `${file}.${randomUUID()}`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(temp, browser);
  renameSync(temp, file);
}

export async function openBrowserLink(value) {
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol))
    throw new Error("Unsupported link");
  const executable = browserExecutable(selectedBrowser());
  if (!executable) throw new Error("Browser unavailable");
  await new Promise((resolve, reject) => {
    // This absolute path is resolved from installed Windows applications.
    // The browser is never part of Next's deployment file list.
    const child = spawn(/* turbopackIgnore: true */ executable, [url.href], {
      detached: true,
      stdio: "ignore",
    });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve(true);
    });
  });
}
