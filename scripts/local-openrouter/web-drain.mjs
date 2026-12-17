import { randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Keep control off the web port. The service record holds a fresh random
// pipe name and a separate credential for this one instance.
export function newWebInstance() {
  return randomBytes(32).toString("hex");
}

export async function acceptWebDrain(server, instance, finish) {
  if (!instance) return;
  const { path, credential } = channel(instance);
  const control = createServer((socket) => {
    socket.setTimeout(2000, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.on("readable", () => {
      const token = socket.read(credential.length);
      if (!token) return;
      if (
        !control.listening ||
        token.length !== credential.length ||
        !timingSafeEqual(token, credential)
      ) {
        socket.destroy();
        return;
      }
      control.close();
      // close() releases the listener immediately. The callback waits for
      // accepted requests, including uploads, sends and streaming replies.
      const drained = new Promise((resolve) => server.close(resolve));
      const acknowledged = new Promise((resolve) =>
        socket.once("close", resolve),
      );
      socket.end("released");
      // Bound the lifetime of abandoned streams and upgraded sockets.
      const deadline = setTimeout(() => process.exit(0), 120_000);
      deadline.unref();
      Promise.all([drained, acknowledged]).then(() => {
        clearTimeout(deadline);
        finish();
      });
    });
  });
  control.listen(path);
  await once(control, "listening");
  control.on("error", () => control.close());
  control.unref();
  return control;
}

export async function drainWeb(entry) {
  if (entry?.name !== "web" || !valid(entry.instance)) return false;
  const { path, credential } = channel(entry.instance);
  const socket = connect(path);
  socket.setTimeout(2000, () => socket.destroy());
  try {
    socket.write(credential);
    let reply = "";
    for await (const chunk of socket) {
      reply += chunk;
      if (reply.length >= 8) return reply === "released";
    }
    return false;
  } catch {
    // A dead or unresponsive process goes through the launcher's verified
    // PID and start-time checks, just like a pre-drain release.
    return false;
  } finally {
    socket.destroy();
  }
}

function valid(instance) {
  return typeof instance === "string" && /^[a-f0-9]{64}$/.test(instance);
}

function channel(instance) {
  if (!valid(instance)) throw new Error("Invalid web instance");
  const name = `1a2o-web-${instance.slice(0, 32)}`;
  return {
    path:
      process.platform === "win32"
        ? `\\\\.\\pipe\\${name}`
        : join(tmpdir(), name),
    credential: Buffer.from(instance.slice(32), "hex"),
  };
}
