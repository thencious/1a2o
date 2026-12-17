// Import before application modules. Their Redis clients read the environment
// once. A suite must never publish or flush keys on an installed app's server.
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import Redis from "ioredis";
import { afterAll, vi } from "vitest";
import { createRedisHttpServer } from "@/scripts/local-dev/redis-http";
import { getAvailablePort } from "./port";

const fixture =
  process.env.RUN_INTEGRATION_TESTS === "true" ? await startRedis() : null;
if (fixture) {
  vi.stubEnv("REDIS_URL", fixture.url);
  vi.stubEnv("REDIS_HTTP_URL", fixture.http.url);
  vi.stubEnv("REDIS_HTTP_TOKEN", fixture.token);
  afterAll(async () => {
    try {
      await fixture.http.close();
    } finally {
      fixture.client.disconnect();
      await fixture.stop();
    }
  });
}

export function testRedis() {
  if (!fixture) throw new Error("Mail integration fixture is not running");
  return fixture.client;
}

async function startRedis() {
  const port = await getAvailablePort();
  const password = randomUUID();
  const token = randomUUID();
  const url = `redis://:${password}@127.0.0.1:${port}`;
  const binary = process.env.TEST_GARNET_EXE;
  const stop = binary
    ? await startGarnet(binary, port, password)
    : await startDocker(port, password);
  const client = new Redis(url, {
    maxRetriesPerRequest: 2,
    connectTimeout: 2000,
  });
  client.on("error", () => {
    // ping below reports the connection error if startup never completes.
  });
  try {
    await vi.waitFor(
      async () => {
        if ((await client.ping()) !== "PONG")
          throw new Error("Waiting for test Redis");
      },
      { timeout: 10_000 },
    );
    const http = await createRedisHttpServer({ redis: client, token });
    return { url, token, client, http, stop };
  } catch (error) {
    client.disconnect();
    await stop();
    throw error;
  }
}

async function startDocker(port: number, password: string) {
  const execute = promisify(execFile);
  const { stdout } = await execute("docker", [
    "run",
    "--rm",
    "--detach",
    "--publish",
    `127.0.0.1:${port}:6379`,
    "redis:7",
    "redis-server",
    "--save",
    "",
    "--appendonly",
    "no",
    "--requirepass",
    password,
  ]);
  const id = stdout.trim();
  if (!/^[a-f0-9]{64}$/.test(id))
    throw new Error("Unexpected test container ID");
  return async () => {
    await execute("docker", ["rm", "--force", id]);
  };
}

async function startGarnet(binary: string, port: number, password: string) {
  const cwd = await mkdtemp(join(tmpdir(), "mail-test-redis-"));
  const child = spawn(
    binary,
    [
      "--port",
      String(port),
      "--bind",
      "127.0.0.1",
      "--lua",
      "--auth",
      "Password",
      "--password",
      password,
      "--memory",
      "64m",
      "--index",
      "8m",
    ],
    { cwd, windowsHide: true, stdio: "ignore" },
  );
  const closed = new Promise<void>((resolve) =>
    child.once("close", () => resolve()),
  );
  function terminate() {
    if (child.exitCode === null && child.pid) child.kill();
  }
  process.once("exit", terminate);
  async function stop() {
    process.off("exit", terminate);
    terminate();
    await closed;
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
  }
  try {
    await once(child, "spawn");
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
