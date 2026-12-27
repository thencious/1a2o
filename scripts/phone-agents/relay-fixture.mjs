import { env } from "node:process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { displayTarget, issueInstallation } from "./storage.mjs";
import { WebSocket } from "./local.mjs";
import {
  protocol,
  randomKey,
} from "../../apps/web/utils/agents/phone/protocol.mjs";

export async function testRelay(options = {}) {
  const require = createRequire(import.meta.url);
  const { Miniflare, convertV4MiniflareOptions } = require(
    env.MINIFLARE_MODULE || "miniflare",
  );
  const secret = randomKey();
  const args = {
    host: "127.0.0.1",
    ...options,
    workers: [
      {
        name: "agents-test",
        modules: true,
        scriptPath: resolve(
          import.meta.dirname,
          "../../apps/agent-relay/worker.mjs",
        ),
        compatibilityDate: "2026-01-02",
        bindings: { SIGNING_SECRET: secret },
        durableObjects: { CHANNEL: { className: "Channel", useSQLite: true } },
      },
    ],
  };
  const fixture = new Miniflare(
    convertV4MiniflareOptions ? convertV4MiniflareOptions(args) : args,
  );
  const url = await fixture.ready;
  const config = issueInstallation(`wss://${url.host}`, secret);
  const local = url.origin.replace("http", "ws");
  const pc = ({ url, headers }) =>
    new WebSocket(url.replace(config.url, local), {
      headers,
      ca: options.httpsCert,
    });
  const phone = ({ token, tenant, grant }) =>
    new WebSocket(
      `${local}/v1/${tenant}/phone`,
      [protocol, `access.${grant}.${token}`],
      { ca: options.httpsCert },
    );
  function display(token) {
    const target = displayTarget(config, secret, token);
    return {
      ...target,
      endpoint: target.endpoint.replace("https:", url.protocol),
    };
  }
  return { config, pc, phone, display, dispose: () => fixture.dispose() };
}
