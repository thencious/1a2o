import http from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import { atomicWrite } from "../../apps/web/utils/storage/files.mjs";
import { desktopAgents } from "./local.mjs";
import { createHost } from "./host.mjs";
import { vault, directory, validate } from "./storage.mjs";

process.loadEnvFile(resolve(import.meta.dirname, "../../apps/web/.env.local"));
const agents = desktopAgents();
const store = vault();
const config = validate(await store.read("config"));
const devices = await store.read("devices", []);
const authorization = Buffer.from(
  `Bearer ${createHmac("sha256", process.env.INTERNAL_API_KEY).update("1a2o/phone-control/v1").digest("hex")}`,
);
let host;

const admin = http.createServer(
  { requestTimeout: 5000, headersTimeout: 5000 },
  async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    const supplied = Buffer.from(req.headers.authorization || "");
    if (
      !host ||
      req.headers.origin ||
      req.headers.host !== "127.0.0.1:3014" ||
      authorization.length !== supplied.length ||
      !timingSafeEqual(supplied, authorization)
    ) {
      res.writeHead(403);
      return res.end("{}");
    }
    try {
      if (req.method === "GET" && req.url === "/status")
        return res.end(JSON.stringify(host.status()));
      if (req.method === "POST" && req.url === "/invite")
        return res.end(JSON.stringify(await host.invite()));
      if (
        req.method === "DELETE" &&
        /^\/devices\/[a-f0-9-]{36}$/.test(req.url)
      ) {
        await host.revoke(req.url.slice(9));
        return res.end("{}");
      }
      res.writeHead(404);
      res.end("{}");
    } catch {
      res.writeHead(503);
      res.end("{}");
    }
  },
);
await new Promise((ok, fail) => {
  admin.on("error", fail);
  admin.listen(3014, "127.0.0.1", ok);
});
host = createHost({
  config,
  agents,
  devices,
  save: (all) => store.save("devices", all),
});
await atomicWrite(
  resolve(directory, "worker.json"),
  JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }),
);
