import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { acceptWebDrain } from "./web-drain.mjs";

const host = "127.0.0.1";
const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("Invalid web port");

// Use the same HTTP listener for the preflight and the installed app so
// Next keeps its router, module cache, streaming responses and upgrade handler.
// Only the launching process has the IPC channel that promotes a candidate.
try {
  await run();
} catch (error) {
  console.error("Web listener failed", error);
  process.exit(1);
}

async function run() {
  const instance = process.env.LOCAL_WEB_INSTANCE;
  delete process.env.LOCAL_WEB_INSTANCE;
  const staged = Boolean(process.send);
  const orphan = () => process.exit(1);
  if (staged) process.once("disconnect", orphan);
  const next = createRequire(resolve("package.json"))("next");
  const app = next({ dir: process.cwd(), dev: false, hostname: host, port });
  await app.prepare();
  const server = createServer(app.getRequestHandler());
  if (staged) {
    await listen(0);
    process.send({ port: server.address().port });
    const [command] = await once(process, "message");
    if (command !== "activate") process.exit(1);
    // Probe requests have completed. No public listener is closed here.
    await new Promise((done, fail) =>
      server.close((error) => (error ? fail(error) : done())),
    );
  }
  await listen(port);
  await acceptWebDrain(server, instance, async () => {
    setTimeout(() => process.exit(0), 5000).unref();
    try {
      await app.close?.();
    } finally {
      process.exit(0);
    }
  }).catch((error) => {
    // Restricted desktops may disable local IPC. The verified process
    // stop still works there, so startup must remain available.
    console.warn("Web drain unavailable", error.code);
  });
  if (staged) {
    process.send({ port });
    const [command] = await once(process, "message");
    if (command !== "commit") process.exit(1);
    process.removeListener("disconnect", orphan);
    // A broken IPC channel also emits disconnect. Acknowledge explicitly so
    // the installer never treats a crashed candidate as a successful update.
    process.send("committed");
    process.disconnect();
  }

  async function listen(at) {
    server.listen(at, host);
    await once(server, "listening");
  }
}
