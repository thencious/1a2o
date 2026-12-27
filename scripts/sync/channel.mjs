import { Agent } from "node:https";
import { createRequire } from "node:module";
import {
  changesURL,
  syncProtocol,
} from "../../apps/web/public/open-todo-zero/sync-events.mjs";

const require = createRequire(
  new URL("../../apps/web/package.json", import.meta.url),
);
let agent;

export function connectChanges(config) {
  const { WebSocket } = require("ws");
  agent ??= new Agent({ proxyEnv: process.env });
  return new WebSocket(changesURL(config.url), syncProtocol, {
    headers: { Authorization: `Bearer ${config.token}` },
    agent,
    perMessageDeflate: false,
    maxPayload: 1024,
    handshakeTimeout: 12_000,
  });
}

// Require a round trip before allowing an existing installation to switch.
export function verifyChanges(config) {
  return new Promise((resolve, reject) => {
    const socket = connectChanges(config);
    const timeout = setTimeout(failed, 18_000);
    function failed() {
      clearTimeout(timeout);
      socket.terminate();
      reject(
        Error("The new service did not confirm the secure live connection."),
      );
    }
    socket.once("error", failed);
    socket.once("open", () => socket.send(":ping"));
    socket.once("close", () => {
      clearTimeout(timeout);
      reject(
        Error(
          "The new service closed the live connection before confirmation.",
        ),
      );
    });
    socket.on("message", (data) => {
      if (data.toString() !== ":pong") return;
      clearTimeout(timeout);
      resolve();
      socket.close();
    });
  });
}
