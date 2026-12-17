import { spawn } from "node:child_process";
import { closeSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { validateReleaseDirectory } from "./release-policy.mjs";
import { webLaunchEnvironment } from "./windows-proxy.mjs";
import { openServiceLogs } from "./service-logs.mjs";
import { newWebInstance } from "./web-drain.mjs";

const host = "127.0.0.1";

export function webArguments(port) {
  return [resolve(import.meta.dirname, "web-server.mjs"), String(port)];
}

export async function isWebReady(port, timeoutMs) {
  const origin = `http://${host}:${port}`;
  const options = {
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "manual",
  };
  try {
    const response = await fetch(`${origin}/api/health`, options);
    if (response.status !== 200) {
      await response.body?.cancel();
      return false;
    }
    if ((await response.json())?.status !== "ok") return false;
    const app = response.headers.get("x-workspace-app");
    if (app !== null) return app === "1a2o";

    // Pre-marker releases still need to launch if an update is rolled back.
    const legacy = await fetch(`${origin}/api/auth/ok`, options);
    if (legacy.status === 200) return (await legacy.json())?.ok === true;
    await legacy.body?.cancel();
  } catch {
    // There may be no listener yet, or an unrelated app may own the port.
  }
  return false;
}

export async function waitForWeb(port, child, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child && (child.exitCode !== null || child.signalCode)) break;
    if (await isWebReady(port, Math.max(1, deadline - Date.now()))) return;
    await delay(100);
  }
  throw new Error(
    `Web health check failed on port ${port}. Check the local web logs.`,
  );
}

function workspaceAssets(app, origin) {
  const assets = new Set();
  for (const template of ["index.html", "notes.html"]) {
    const html = readFileSync(
      resolve(app, "public/open-todo-zero", template),
      "utf8",
    );
    for (const match of html.matchAll(
      /<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"/g,
    )) {
      const url = new URL(match[1], `${origin}/open-todo-zero/`);
      if (url.origin === origin && !url.pathname.startsWith("/branding/"))
        assets.add(url.href);
    }
  }
  return assets;
}

async function checkAsset(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(15_000),
    redirect: "manual",
  });
  if (
    !response.ok ||
    response.headers.get("content-type")?.includes("text/html")
  ) {
    await response.body?.cancel();
    throw new Error(`Candidate failed to serve ${new URL(url).pathname}`);
  }
  const bytes = (await response.arrayBuffer()).byteLength;
  if (!bytes) throw new Error(`Empty asset: ${new URL(url).pathname}`);
  return bytes;
}

// The child chooses an ephemeral port and announces it over IPC. The
// installer can only commit the PID it actually tested. Losing the parent
// before commit will close the candidate, including during a failed swap.
export async function prepareWebRelease(
  root,
  directory,
  { port = 3000, probeOnly = false } = {},
) {
  validateReleaseDirectory(directory);
  const cwd = resolve(root, "apps/web");
  const { webEnvironment, proxyKey } = webLaunchEnvironment();
  const [out, err] = openServiceLogs(
    resolve(root, ".context/logs"),
    probeOnly || port !== 3000 ? "update-probe" : "web",
  );
  const started = new Date().toISOString();
  const instance = newWebInstance();
  const began = performance.now();
  let child;
  try {
    child = spawn(process.execPath, webArguments(port), {
      cwd,
      env: {
        ...webEnvironment,
        LOCAL_NEXT_BUILD_DIR: directory,
        LOCAL_WEB_INSTANCE: instance,
      },
      windowsHide: true,
      detached: true,
      stdio: ["ignore", out, err, "ipc"],
    });
  } finally {
    closeSync(out);
    closeSync(err);
  }
  const exited = new Promise((done) => child.once("close", done));
  let committed = false;
  async function dispose() {
    if (committed) return;
    if (child.exitCode === null && !child.signalCode) child.kill();
    await exited;
  }
  try {
    const probe = await serverReply(child);
    await waitForWeb(probe, child);
    const readyMs = Math.round(performance.now() - began);
    const shell = await verifyShell(cwd, `http://${host}:${probe}`);
    const metrics = { readyMs, ...shell };
    return {
      exited,
      metrics,
      async activate() {
        if (probeOnly)
          throw new Error("A measurement server cannot be installed");
        const start = performance.now();
        if ((await serverReply(child, "activate")) !== port)
          throw new Error("Candidate bound the wrong port");
        await waitForWeb(port, child, 15000);
        metrics.activateMs = Math.round(performance.now() - start);
        return { name: "web", pid: child.pid, started, proxyKey, instance };
      },
      async commit() {
        const start = performance.now();
        await serverReply(child, "commit");
        if (child.exitCode !== null || child.signalCode)
          throw new Error("Web process exited before activation");
        metrics.commitMs = Math.round(performance.now() - start);
        committed = true;
        child.unref();
      },
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

function serverReply(child, command) {
  return new Promise((resolve, reject) => {
    if (!child.connected || child.exitCode !== null || child.signalCode) {
      reject(new Error("Web process exited before it was ready"));
      return;
    }
    const timer = setTimeout(
      () => fail(new Error("Web listener timed out")),
      command ? 15000 : 90000,
    );
    function cleanup() {
      clearTimeout(timer);
      child.off("error", fail);
      child.off("exit", exited);
      child.off("disconnect", exited);
      child.off("message", receive);
    }
    function fail(error) {
      cleanup();
      reject(error);
    }
    function exited() {
      fail(
        new Error(
          "Web process exited before it was ready. Check .context/logs.",
        ),
      );
    }
    function receive(message) {
      cleanup();
      if (command === "commit") {
        if (message === "committed") resolve();
        else reject(new Error("Web process did not confirm activation"));
        return;
      }
      if (
        Number.isInteger(message?.port) &&
        message.port > 0 &&
        message.port <= 65535
      )
        resolve(message.port);
      else reject(new Error("Invalid web listener response"));
    }
    child.once("error", fail);
    child.once("exit", exited);
    child.once("disconnect", exited);
    child.once("message", receive);
    if (command)
      child.send(command, (error) => {
        if (error) fail(error);
      });
  });
}

export async function probeRelease(root, directory) {
  const candidate = await prepareWebRelease(root, directory, {
    probeOnly: true,
  });
  try {
    return candidate.metrics;
  } finally {
    await candidate.dispose();
  }
}

// Check the actual browser entrypoints. A green health endpoint alone would
// also pass with a missing stylesheet, broken JS entry or HTML fallback.
export async function verifyShell(app, origin) {
  const login = await fetch(`${origin}/login`, {
    signal: AbortSignal.timeout(45_000),
    redirect: "manual",
  });
  if (!login.ok) throw new Error("Candidate login page failed");
  const html = await login.text();
  const entries = new Set();
  for (const match of html.matchAll(
    /<(?:script|link)\b[^>]*?(?:src|href)="([^"]+)"/g,
  )) {
    const url = new URL(match[1], origin);
    if (
      url.origin === origin &&
      url.pathname.startsWith("/_next/static/") &&
      /\.(js|css)$/.test(url.pathname)
    )
      entries.add(url.href);
  }
  if (![...entries].some((url) => new URL(url).pathname.endsWith(".js")))
    throw new Error("Candidate has no browser entrypoint");
  const assets = workspaceAssets(app, origin);
  const [sizes] = await Promise.all([
    Promise.all(Array.from(entries, checkAsset)),
    Promise.all(Array.from(assets, checkAsset)),
  ]);
  return {
    entryFiles: entries.size,
    entryBytes: sizes.reduce((sum, size) => sum + size, 0),
    editorFiles: assets.size,
  };
}
