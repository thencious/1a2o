import assert from "node:assert/strict";
import {
  closeSync,
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { once } from "node:events";
import { openServiceLog } from "./service-logs.mjs";
import { availableProbePort } from "./release-policy.mjs";
import { drainWeb, newWebInstance } from "./web-drain.mjs";
import {
  prepareWebRelease,
  verifyShell,
  waitForWeb,
  isWebReady,
} from "./web-runtime.mjs";

test("launch, activation and updates require the same local health response", async (t) => {
  let reply;
  let marker = "1a2o";
  let signInChecks = 0;
  const server = createServer((request, response) => {
    if (request.url === "/api/auth/ok") {
      signInChecks++;
      return response.end('{"ok":true}');
    }
    if (marker) response.setHeader("x-workspace-app", marker);
    if (reply === "redirect") response.writeHead(302, { Location: "/login" });
    response.end(reply);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const port = server.address().port;
  for (reply of [
    "<html></html>",
    '{"ok":true}',
    '{"status":true}',
    "redirect",
  ]) {
    assert.equal(await isWebReady(port, 2000), false);
  }
  reply = '{"status":"ok"}';
  assert.equal(await isWebReady(port, 2000), true);
  marker = "other";
  assert.equal(await isWebReady(port, 2000), false);
  assert.equal(signInChecks, 0);
  marker = null;
  assert.equal(await isWebReady(port, 2000), true);
  assert.equal(signInChecks, 1);
});

test("probe checks same-origin browser chunks and shared editors and rejects HTML fallbacks", async (t) => {
  const app = mkdtempSync(resolve(tmpdir(), "shell-probe-"));
  const dir = resolve(app, "public/open-todo-zero");
  mkdirSync(dir, { recursive: true });
  for (const name of ["index", "notes"])
    writeFileSync(
      resolve(dir, `${name}.html`),
      '<script src="shared.js"></script>',
    );
  let broken = false;
  const requests = [];
  const server = createServer((req, res) => {
    requests.push(req.url);
    if (req.url === "/api/health") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("x-workspace-app", "1a2o");
      return res.end('{"status":"ok"}');
    }
    if (req.url === "/login")
      return res.end(
        '<link href="/_next/static/site.css"><script src="/_next/static/main.js"></script><script src="https://example.invalid/_next/static/tracker.js"></script>',
      );
    if (broken && req.url === "/_next/static/main.js")
      res.setHeader("Content-Type", "text/html");
    res.end("asset");
  });
  t.after(() => {
    server.close();
    assert.equal(dirname(app), resolve(tmpdir()));
    rmSync(app, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  await waitForWeb(port, null, 2000);
  assert.deepEqual(await verifyShell(app, origin), {
    entryFiles: 2,
    entryBytes: 10,
    editorFiles: 1,
  });
  assert.equal(
    requests.filter((url) => url === "/open-todo-zero/shared.js").length,
    1,
  );
  broken = true;
  await assert.rejects(verifyShell(app, origin), /main\.js/);
});

test("large logs rotate on launch and retain two previous generations", (t) => {
  const folder = mkdtempSync(resolve(tmpdir(), "service-log-"));
  t.after(() => {
    assert.equal(dirname(folder), resolve(tmpdir()));
    rmSync(folder, { recursive: true, force: true });
  });
  const path = resolve(folder, "web.log");
  for (const text of ["first", "second", "third"]) {
    writeFileSync(path, text);
    closeSync(openServiceLog(folder, "web.log", 4));
  }
  assert.equal(readFileSync(path, "utf8"), "");
  assert.equal(readFileSync(`${path}.1`, "utf8"), "third");
  assert.equal(readFileSync(`${path}.2`, "utf8"), "second");
  assert.throws(() => openServiceLog(folder, "../web.log"), /Invalid/);
});

function stagedFixture(t) {
  const root = mkdtempSync(resolve(tmpdir(), "release-host-"));
  const app = resolve(root, "apps/web");
  for (const dir of [
    ".context/logs",
    "apps/web/public/open-todo-zero",
    "apps/web/node_modules/next",
  ])
    mkdirSync(resolve(root, dir), { recursive: true });
  t.after(() => {
    assert.equal(dirname(root), resolve(tmpdir()));
    rmSync(root, { recursive: true, force: true });
  });
  for (const name of ["notes", "index"])
    writeFileSync(
      resolve(app, "public/open-todo-zero", `${name}.html`),
      '<script src="editor.js"></script>',
    );
  writeFileSync(
    resolve(app, "node_modules/next/index.js"),
    `
    module.exports=()=>({
      async prepare(){setTimeout(()=>process.exit(1),15000).unref();},
      getRequestHandler(){return (req,res)=>{
        if(req.url==="/api/health"){
          res.setHeader("x-workspace-app","1a2o");
          return res.end(JSON.stringify({status:"ok"}));
        }
        if(req.url==="/login")return res.end('<script src="/_next/static/check.js"></script>');
        if(req.url==="/shutdown")return res.end("closed",()=>process.exit(0));
        if(req.url==="/hold"){
          res.write("started");
          const timer=setInterval(()=>{
            if(!require("node:fs").existsSync("finish-request"))return;
            clearInterval(timer);
            res.end(" and finished by "+process.pid);
          },10);
          return;
        }
        res.end(String(process.pid));
      };}
    });
  `,
  );
  return root;
}

test("hands off the listener while an accepted request finishes on the previous server", async (t) => {
  const root = stagedFixture(t);
  const port = await availableProbePort();
  const host = `http://127.0.0.1:${port}`;
  const held = resolve(root, "apps/web/finish-request");
  const old = await prepareWebRelease(root, ".next-releases/first", { port });
  const next = await prepareWebRelease(root, ".next-releases/second", { port });
  let prior;
  let current;
  try {
    prior = await old.activate();
    await old.commit();
    assert.equal(
      await drainWeb({
        ...prior,
        instance: prior.instance.slice(0, 32) + newWebInstance().slice(32),
      }),
      false,
    );
    assert.equal(await isWebReady(port, 2000), true);
    const pending = await fetch(`${host}/hold`);
    assert.equal(await drainWeb(prior), true);
    current = await next.activate();
    await next.commit();
    assert.equal(
      await (await fetch(`${host}/pid`)).text(),
      String(current.pid),
    );
    writeFileSync(held, "");
    assert.equal(await pending.text(), `started and finished by ${prior.pid}`);
    await old.exited;
    assert.equal(await drainWeb(prior), false);
    assert.equal(await isWebReady(port, 2000), true);
  } finally {
    writeFileSync(held, "");
    await Promise.all([drainWeb(current), drainWeb(prior)]);
    await Promise.all([old.dispose(), next.dispose()]);
    await Promise.all([old.exited, next.exited]);
  }
});

test("the checked process takes the production port, survives commit and retains its PID", async (t) => {
  const root = stagedFixture(t);
  const port = await availableProbePort();
  const candidate = await prepareWebRelease(root, ".next-releases/test", {
    port,
  });
  try {
    assert.equal(candidate.metrics.editorFiles, 1);
    const record = await candidate.activate();
    await candidate.commit();
    const host = `http://127.0.0.1:${port}`;
    try {
      const response = await fetch(`${host}/pid`);
      assert.equal(await response.text(), String(record.pid));
      assert.equal(await isWebReady(port, 2000), true);
    } finally {
      await fetch(`${host}/shutdown`);
      await candidate.exited;
    }
  } finally {
    await candidate.dispose();
  }
});

test("disconnecting during commit cannot report a successful installation", async (t) => {
  const root = stagedFixture(t);
  const server = resolve(root, "apps/web/node_modules/next/index.js");
  writeFileSync(
    server,
    `process.prependListener("message", message => {
      if (message === "commit") process.exit(1);
    });
    ${readFileSync(server, "utf8")}`,
  );
  const candidate = await prepareWebRelease(root, ".next-releases/test", {
    port: await availableProbePort(),
  });
  try {
    await candidate.activate();
    await assert.rejects(candidate.commit(), /exited/);
  } finally {
    await candidate.dispose();
  }
});

test("a candidate never adopts or shuts down a different server on its target port", async (t) => {
  const root = stagedFixture(t);
  const other = createServer((_req, res) => res.end("unrelated service"));
  other.listen(0, "127.0.0.1");
  await once(other, "listening");
  t.after(() => other.close());
  const port = other.address().port;
  const candidate = await prepareWebRelease(root, ".next-releases/test", {
    port,
  });
  try {
    await assert.rejects(candidate.activate(), /exited/);
  } finally {
    await candidate.dispose();
  }
  const response = await fetch(`http://127.0.0.1:${port}`);
  assert.equal(await response.text(), "unrelated service");
});
